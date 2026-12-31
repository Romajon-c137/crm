import { autoTasks } from '../tenants/preferences'
import { intakeOwner, intakeTarget } from 'src/common/pipeline-stages/intake'
import { ConflictException, Injectable, Optional } from '@nestjs/common'
import { EventEmitter2 } from '@nestjs/event-emitter'
import { WORKSPACE_DEAL_EVENT, WorkspaceDealEvent } from '../workspace-push/workspace-event'
import type { SendOptions } from '../inbox/media'

import { PrismaService } from 'src/common/services/prisma.service'
import { resolveRoutedStageWith } from '../deal/deal.repo'
import { MAX_OPEN_STAGES } from '../pipeline-stages/pipeline-stages.model'

import { toChatMessage, CHAT_MESSAGE_EVENT, ChatEvent } from './events'
import { Prisma } from '../../../generated/prisma-client/client'

export function outboundFields(text: string, options: SendOptions) {
  const { media, authorId, replyToMessageId } = options
  return {
    type: media?.type ?? 'text',
    text: media ? (media.type === 'document' ? media.name : null) : text,
    ...(media && {
      ...(media.assetId && { assetId: media.assetId }),
      mediaUrl: media.url,
      mediaName: media.name,
      mediaMime: media.mimetype,
      mediaBytes: media.size,
    }),
    ...(authorId && { authorId }),
    ...(replyToMessageId && { replyToMessageId }),
  }
}
const stageName = 'Новые из WhatsApp'
export type InboundDialog = { contactName?: string; avatarUrl?: string; receivedAt: number; messageId?: string }
export type PreviewEvent = {
  phone: string
  messageId: string
  sentAt: Date
  text: string | null
  edited: boolean
  deleted: boolean
}

export type HistoryEvent = {
  assetId?: string
  mediaName?: string | null
  mediaMime?: string | null
  mediaBytes?: number | null
  replyToMessageId?: string | null
  messageId: string
  phone: string
  direction: 'inbound' | 'outbound'
  type: string
  text: string | null
  mediaUrl: string | null
  status: string | null
  sentAt: Date
  edited: boolean
  deleted: boolean
}

const statusRank: Record<string, number> = { accepted: 0, sent: 1, error: 2, failed: 2, delivered: 3, read: 4 }

export function laterStatus(known: string | null, next: string | null) {
  if (!next) return known
  if (!known) return next
  const previous = statusRank[known]
  const incoming = statusRank[next]
  return previous !== undefined && (incoming === undefined || incoming <= previous) ? known : next
}

import { current } from './channel'
@Injectable()
export class InboxStore {
  constructor(
    protected readonly prisma: PrismaService,
    @Optional() protected readonly events?: EventEmitter2,
  ) {}
  async sent(
    tenantId: string,
    connection: { channelId: string },
    phone: string,
    text: string,
    options: SendOptions,
    id: string,
    messageId: string,
    sentVia?: string,
  ) {
    const where = { tenantId_channelId_messageId: { tenantId, channelId: connection.channelId, messageId } }
    let stored: Awaited<ReturnType<Prisma.TransactionClient['wazzupMessage']['create']>>
    try {
      stored = await this.prisma.wazzupMessage.create({
        data: {
          id,
          tenantId,
          channelId: connection.channelId,
          phone,
          messageId,
          direction: 'outbound',
          sentVia,
          ...outboundFields(text, options),
          status: 'sent',
          sentAt: new Date(),
        },
      })
      this.events?.emit(CHAT_MESSAGE_EVENT, this.messageNotice(stored))
    } catch (error) {
      // The echo webhook can win the race and insert the row first; the unique
      // key then rejects our insert. Adopt that row instead of failing a
      // message that was already delivered to the client.
      if ((error as { code?: string }).code !== 'P2002') throw error
      // Keep the status the echo already stored (sent/delivered/read).
      await this.prisma.wazzupMessage.updateMany({
        where: {
          tenantId,
          channelId: connection.channelId,
          phone,
          messageId,
          direction: 'outbound',
          deleted: false,
          edited: false,
          text: null,
        },
        data: Object.keys(options).length ? outboundFields(text, options) : { text },
      })
      if (options.authorId)
        await this.prisma.wazzupMessage.updateMany({
          where: { tenantId, channelId: connection.channelId, messageId, phone, direction: 'outbound', authorId: null },
          data: { authorId: options.authorId, replyToMessageId: options.replyToMessageId },
        })
      if (sentVia)
        await this.prisma.wazzupMessage.updateMany({
          where:{tenantId,channelId:connection.channelId,phone,messageId,direction:'outbound',sentVia:null},
          data:{sentVia,...(options.media?.assetId && outboundFields(text,options))},
        })
      stored = await this.prisma.wazzupMessage.findUniqueOrThrow({ where: { ...where, phone, direction: 'outbound' } })
    }
    return toChatMessage({ ...stored, direction: 'outbound' })
  }

  async changed(tenantId: string, connection: { channelId: string }, messageId: string, text?: string) {
    const where = { tenantId, channelId: connection.channelId, messageId, deleted: false }
    const deleted = text === undefined
    await this.prisma.$transaction([
      this.prisma.wazzupMessage.updateMany({
        where,
        data: deleted ? { deleted: true } : { edited: true, text },
      }),
      this.prisma.wazzupChatPreview.updateMany({
        where,
        data: { deleted, ...(text && { text: text.slice(0, 250) }) },
      }),
    ])
    const row = await this.prisma.wazzupMessage.findUniqueOrThrow({
      where: { tenantId_channelId_messageId: { tenantId, channelId: connection.channelId, messageId } },
    })
    this.events?.emit(CHAT_MESSAGE_EVENT, this.messageNotice(row))
    return toChatMessage(row)
  }

  async save(
    tenantId: string,
    channelId: string,
    dialogs: Map<string, InboundDialog>,
    previews: PreviewEvent[],
    entries: HistoryEvent[],
    statuses: { messageId: string; status: string }[],
  ) {
    const notices: WorkspaceDealEvent[] = []
    const changed: ChatEvent[] = []
    await this.prisma.$transaction(
      async (tx) => {
        // Serialize webhook deliveries and share the lock used by deal numbering.
        await tx.$queryRaw`SELECT id FROM "Tenant" WHERE id = ${tenantId} FOR NO KEY UPDATE`
        const connection = await current(tx, tenantId)
        if (
          connection?.channelId !== channelId ||
          !(await tx.tenant.findFirst({ where: { id: tenantId, status: 'ACTIVE' }, select: { id: true } }))
        )
          return
        // A retry must not trigger another notification or reopen a deal.
        for (const [phone, dialog] of dialogs) {
          if (
            dialog.messageId &&
            (await tx.wazzupMessage.findUnique({
              where: { tenantId_channelId_messageId: { tenantId, channelId, messageId: dialog.messageId } },
              select: { id: true },
            }))
          )
            dialogs.delete(phone)
        }
        changed.push(...(await this.recordHistory(tx, tenantId, channelId, entries)))
        for (const { messageId, status } of statuses) {
          const where = { tenantId_channelId_messageId: { tenantId, channelId, messageId } }
          const row = await tx.wazzupMessage.findUnique({ where })
          if (row?.direction !== 'outbound' || row.deleted) continue
          const next = laterStatus(row.status, status)
          if (status === 'edited' ? row.edited : next === row.status) continue
          const data = status === 'edited' ? { edited: true } : { status: next }
          changed.push(this.messageNotice(await tx.wazzupMessage.update({ where, data })))
        }
        for (const { phone, messageId, sentAt, text, edited, deleted } of previews) {
          const key = { tenantId, channelId, phone }
          const where = { tenantId_channelId_phone: key }
          const known = await tx.wazzupChatPreview.findUnique({ where })
          if (known?.messageId === messageId) {
            if (!known.deleted && edited && !deleted) await tx.wazzupChatPreview.update({ where, data: { text } })
            if (!known.deleted && deleted) {
              await tx.wazzupChatPreview.update({ where, data: { deleted } })
            }
          } else if (!edited && (!known || sentAt >= known.sentAt)) {
            const data = { messageId, sentAt, text, deleted }
            await tx.wazzupChatPreview.upsert({ where, create: { ...key, ...data }, update: data })
          }
        }
        for (const [phone, { contactName, avatarUrl, receivedAt, messageId }] of dialogs) {
          const where = { tenantId_channelId_phone: { tenantId, channelId, phone } }
          const known = await tx.wazzupInboundDialog.findUnique({ where })
          if (known && avatarUrl) await tx.wazzupInboundDialog.update({ where, data: { avatarUrl } })

          const [matched] = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM "Contact" WHERE "tenantId" = ${tenantId} AND "deletedAt" IS NULL
          AND regexp_replace(regexp_replace("phone", '[+ .()-]', '', 'g'), '^0?([1-9][0-9]{8})$', '996' || chr(92) || '1') = ${phone}
          ORDER BY "createdAt", id LIMIT 1`
          const history = matched
            ? await tx.deal.findMany({
                where: { tenantId, contactId: matched.id, deletedAt: null },
                select: {
                  id: true,
                  stageId: true,
                  ownerId: true,
                  stage: true,
                  updatedAt: true,
                  archivedAt: true,
                  pipelineStage: { select: { kind: true } },
                },
                orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
              })
            : []
          const active = history.find(
            (deal) =>
              !deal.archivedAt &&
              (deal.pipelineStage
                ? deal.pipelineStage.kind === 'OPEN'
                : !['CLOSED_WON', 'CLOSED_LOST'].includes(deal.stage)),
          )
          const latest = history[0]
          const lost =
            latest &&
            !latest.archivedAt &&
            (latest.pipelineStage ? latest.pipelineStage.kind === 'LOST' : latest.stage === 'CLOSED_LOST')
              ? latest
              : null
          // A replay or a delayed message sent before the loss must not restore the card.
          const reopen = lost && receivedAt > lost.updatedAt.getTime() ? lost : null

          // An Astra dialog can exist solely because import cached a profile photo.
          // Only a previous live inbound message should suppress first-contact intake.
          const firstInbound = !active && !latest?.archivedAt && !lost && (!known ||
            (connection.provider === 'astra' && messageId && !await tx.wazzupMessage.findFirst({
              where: { tenantId, channelId, phone, direction: 'inbound', receivedAt: { gt: new Date(0) },
                messageId: { not: messageId } },
              select: { id: true },
            })))
          if (!active && !latest?.archivedAt && (reopen || firstInbound)) {
            let target = await intakeTarget(tx, tenantId, 'wazzup', channelId)
            // Retain legacy intake and tunnels until the admin explicitly chooses a pipeline.
            if (!target) {
              const pipeline = await tx.pipeline.findFirst({
                where: { tenantId, isDefault: true },
                select: { id: true },
              })
              if (!pipeline) throw new ConflictException('Workspace has no default pipeline')
              const stageScope = { tenantId, pipelineId: pipeline.id }
              let stage = await tx.pipelineStage.findFirst({
                where: { ...stageScope, name: { equals: stageName, mode: 'insensitive' } },
                select: { id: true, kind: true },
              })
              if (stage && stage.kind !== 'OPEN') throw new ConflictException('WhatsApp intake stage is closed')
              if (!stage) {
                if ((await tx.pipelineStage.count({ where: { ...stageScope, kind: 'OPEN' } })) >= MAX_OPEN_STAGES) {
                  throw new ConflictException('Workspace has reached the open stage limit')
                }
                await tx.pipelineStage.updateMany({ where: stageScope, data: { order: { increment: 1 } } })
                stage = await tx.pipelineStage.create({
                  data: { ...stageScope, name: stageName, kind: 'OPEN', probability: 0, order: 0 },
                  select: { id: true, kind: true },
                })
              }
              target = await resolveRoutedStageWith(tx, tenantId, stage.id)
              if (!target) throw new ConflictException('WhatsApp intake route is invalid')
            }
            if (reopen) {
              await tx.deal.updateMany({
                where: { tenantId, id: reopen.id, archivedAt: null, deletedAt: null, updatedAt: reopen.updatedAt },
                data: target,
              })
            } else {
              const owner = await intakeOwner(tx, tenantId, 'wazzup')
              const contact =
                matched ??
                (await tx.contact.create({
                  data: { tenantId, ownerId: owner.id, phone: `+${phone}`, name: contactName ?? `+${phone}` },
                  select: { id: true },
                }))
              const created = await tx.deal.create({
                data: { tenantId, contactId: contact.id, ownerId: owner.id, ...target, title: `+${phone}` },
                select: { id: true },
              })
              if (created?.id)
                await autoTasks(tx, { id: created.id, tenantId, ownerId: owner.id, stageId: target.stageId }, 'new')
              if (created?.id) notices.push({ kind: 'deal', tenantId, userId: owner.id, dealId: created.id })
            }
          }
          const conversationDeal = active ?? reopen
          if (messageId && conversationDeal?.ownerId)
            notices.push({
              kind: 'whatsapp',
              tenantId,
              userId: conversationDeal.ownerId,
              dealId: conversationDeal.id,
              messageId,
            })
          if (!known) await tx.wazzupInboundDialog.create({ data: { tenantId, channelId, phone, avatarUrl } })
        }
      },
      { timeout: 20000 },
    )
    for (const notice of notices) this.events?.emit(WORKSPACE_DEAL_EVENT, notice)
    for (const notice of changed) this.events?.emit(CHAT_MESSAGE_EVENT, notice)
  }

  private async recordHistory(
    tx: Pick<Prisma.TransactionClient, 'wazzupMessage'>,
    tenantId: string,
    channelId: string,
    events: HistoryEvent[],
  ) {
    const changed: ChatEvent[] = []
    for (const event of events) {
      const where = {
        tenantId_channelId_messageId: { tenantId, channelId, messageId: event.messageId },
      }
      const known = await tx.wazzupMessage.findUnique({ where })
      if (known && (known.phone !== event.phone || known.direction !== event.direction)) continue
      // Once a message changes, keep the first local copy through retries and echoes.
      const preserve = known && (known.deleted || event.deleted || (known.edited && !event.edited))
      const deleted = event.deleted || Boolean(known?.deleted)
      const data = {
        ...(event.assetId && !known?.assetId && { assetId: event.assetId }),
        direction: known?.direction ?? event.direction,
        ...(event.mediaName && !preserve && { mediaName: event.mediaName }),
        ...(event.mediaMime && !preserve && { mediaMime: event.mediaMime }),
        ...(event.mediaBytes && !preserve && { mediaBytes: event.mediaBytes }),
        ...(event.replyToMessageId && !preserve && { replyToMessageId: event.replyToMessageId }),
        type: known?.type ?? event.type,
        text: preserve ? known.text : (event.text ?? known?.text ?? null),
        mediaUrl: preserve ? known.mediaUrl : (event.mediaUrl ?? known?.mediaUrl ?? null),
        status: laterStatus(known?.status ?? null, event.status),
        edited: event.edited || Boolean(known?.edited),
        deleted,
      }
      const unchanged =
        known &&
        (!data.assetId || known.assetId === data.assetId) &&
        known.direction === data.direction &&
        (!data.mediaMime || known.mediaMime === data.mediaMime) &&
        (!data.mediaBytes || known.mediaBytes === data.mediaBytes) &&
        (!data.mediaName || known.mediaName === data.mediaName) &&
        (!event.replyToMessageId || known.replyToMessageId === event.replyToMessageId) &&
        known.type === data.type &&
        known.text === data.text &&
        known.mediaUrl === data.mediaUrl &&
        known.status === data.status &&
        known.edited === data.edited &&
        known.deleted === data.deleted
      const stored =
        known && unchanged
          ? null
          : known
            ? await tx.wazzupMessage.update({ where, data })
            : await tx.wazzupMessage.create({
                data: {
                  tenantId,
                  channelId,
                  phone: event.phone,
                  messageId: event.messageId,
                  sentAt: event.sentAt,
                  ...data,
                },
              })
      if (stored) changed.push(this.messageNotice(stored))
    }
    return changed
  }

  messageNotice(message: {
    mediaName?: string | null
    mediaMime?: string | null
    mediaBytes?: number | null
    tenantId: string
    channelId: string
    phone: string
    messageId: string
    id: string
    direction: string
    type: string
    text: string | null
    mediaUrl: string | null
    status: string | null
    replyToMessageId: string | null
    sentAt: Date
    edited: boolean
    deleted: boolean
  }): ChatEvent {
    return {
      tenantId: message.tenantId,
      channelId: message.channelId,
      phone: message.phone,
      messageId: message.messageId,
      message: toChatMessage({
        ...message,
        direction: message.direction === 'outbound' ? 'outbound' : 'inbound',
      }),
    }
  }
}
