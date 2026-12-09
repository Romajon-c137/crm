import { BadGatewayException, ConflictException, Injectable, NotFoundException, Optional } from '@nestjs/common'
import { EventEmitter2 } from '@nestjs/event-emitter'
import { WORKSPACE_DEAL_EVENT, WorkspaceDealEvent } from '../workspace-push/workspace-event'
import { createHmac, timingSafeEqual } from 'crypto'
import { z } from 'zod'
import envConfig from 'src/common/config'
import { decrypt } from 'src/common/crypto/ai-key-cipher'
import { PrismaService } from 'src/common/services/prisma.service'
import { resolveRoutedStageWith } from '../deal/deal.repo'
import { MAX_OPEN_STAGES } from '../pipeline-stages/pipeline-stages.model'

import { partnerRequest, WazzupOAuthService } from './wazzup-oauth.service'

const partnerEvents = ['message.add', 'message.edit', 'message.delete']
const partnerSubscriptions = z.object({
  data: z.array(z.object({ id: z.string(), url: z.string(), event: z.string() })),
})
const party = z.object({
  chat_type: z.string(),
  chat_id: z.string().nullish(),
  phone: z.string().nullish(),
  name: z.string().nullish(),
  avatar: z.string().nullish(),
})
const partnerMessage = z.object({
  message_id: z.string().uuid(),
  channel_id: z.string().uuid(),
  direction: z.enum(['inbound', 'outbound']),
  timestamp: z.number().int().nonnegative().max(8.64e15),
  status: z.string().optional(),
  text: z.string().nullish(),
  attachment: z.unknown(),
  sender: party.nullish(),
  recipient: party,
})

const stageName = 'Новые из WhatsApp'
const webhooksEndpoint = 'https://api.wazzup24.com/v3/webhooks'
const webhookConfig = z.object({
  webhooksUri: z.string().nullish(),
  subscriptions: z.record(z.string(), z.union([z.boolean(), z.literal('true'), z.literal('false')])).nullish(),
})

export type WebhookStatus = 'active' | 'inactive' | 'conflict' | 'unreachable' | 'unavailable'
type WazzupCredentials = { channelId: string; encryptedKey: string; oauthExpiresAt?: Date | null }
type InboundDialog = { contactName?: string; avatarUrl?: string; receivedAt: number; messageId?: string }

function isEnabled(value: unknown) {
  return value === true || value === 'true'
}

function webhookBase(tenantId: string) {
  return new URL(`/api/wazzup/webhook/${tenantId}/`, envConfig.FRONTEND_URL).href
}

function callbackUrl(tenantId: string, channelId: string) {
  return `${webhookBase(tenantId)}${webhookToken(tenantId, channelId)}`
}
const message = z.object({
  messageId: z.string().uuid().optional().catch(undefined),
  channelId: z.string().uuid(),
  chatType: z.literal('whatsapp'),
  chatId: z.string().regex(/^[1-9]\d{7,14}$/),
  isEcho: z.boolean(),
  text: z.string().nullish().catch(undefined),
  status: z.string().optional(),
  dateTime: z.string().optional(),
  isEdited: z.boolean().optional(),
  isDeleted: z.boolean().optional(),
  type: z.string().optional(),
  contact: z
    .object({
      name: z.string().trim().min(1).max(100).nullish().catch(undefined),
      avatarUri: z.string().max(1024).nullish(),
    })
    .nullish(),
})

type PreviewEvent = {
  phone: string
  messageId: string
  sentAt: Date
  text: string | null
  edited: boolean
  deleted: boolean
}

function webhookToken(tenantId: string, channelId: string) {
  return createHmac('sha256', Buffer.from(envConfig.AI_KEY_ENCRYPTION_SECRET, 'base64'))
    .update(JSON.stringify(['wazzup-webhook', tenantId, channelId]))
    .digest('hex')
}

function trustedAvatar(value?: string | null) {
  if (!value) return undefined
  try {
    const url = new URL(value)
    return url.origin === 'https://store.wazzup24.com' && !url.username && !url.password ? url.href : undefined
  } catch {
    return undefined
  }
}

@Injectable()
export class WazzupIntakeService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly events?: EventEmitter2,
    @Optional() private readonly oauth?: WazzupOAuthService,
  ) {}

  async status(tenantId: string, connection: WazzupCredentials): Promise<WebhookStatus> {
    try {
      if (connection.oauthExpiresAt) {
        const { data, url } = await this.partnerConfig(tenantId, connection)
        return partnerEvents.every((event) => data.some((entry) => entry.event === event && entry.url === url))
          ? this.probe(url)
          : 'inactive'
      }
      const config = await this.readConfig(this.headers(tenantId, connection))
      const state = this.classify(tenantId, connection.channelId, config)
      if (state !== 'active') return state
      return this.probe(callbackUrl(tenantId, connection.channelId))
    } catch {
      return 'unavailable'
    }
  }

  private async probe(url: string): Promise<WebhookStatus> {
    try {
      const check = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ test: true }),
        redirect: 'error',
        signal: AbortSignal.timeout(3500),
      })
      return check.status === 200 ? 'active' : 'unreachable'
    } catch {
      return 'unreachable'
    }
  }

  async subscribe(tenantId: string, replaceExternal = false): Promise<{ enabled: true }> {
    const connection = await this.prisma.tenantWazzupConnection.findUnique({ where: { tenantId } })
    if (!connection) throw new NotFoundException('Wazzup is not connected')
    try {
      if (connection.oauthExpiresAt) {
        const { data, url, token } = await this.partnerConfig(tenantId, connection)
        const own = data.filter((entry) => entry.url.startsWith(webhookBase(tenantId)))
        const missing = partnerEvents.filter((event) => !own.some((entry) => entry.event === event))
        const outdated = own.filter((entry) => partnerEvents.includes(entry.event) && entry.url !== url)
        if (outdated.length) {
          await partnerRequest(token, 'webhooks', z.unknown(), 'PATCH', {
            data: outdated.map(({ id, event }) => ({ id, event, url })),
          })
        }
        if (missing.length) {
          await partnerRequest(token, 'webhooks', z.unknown(), 'POST', {
            data: missing.map((event) => ({ event, url })),
          })
        }
        return { enabled: true }
      }
      const headers = this.headers(tenantId, connection)
      const config = await this.readConfig(headers)
      const state = this.classify(tenantId, connection.channelId, config)
      if (state === 'active') return { enabled: true }
      if (state === 'conflict') {
        const configured = new URL(config.webhooksUri)
        const crm = new URL('/api/wazzup/webhook/', envConfig.FRONTEND_URL)
        const anotherWorkspace = configured.origin === crm.origin && configured.pathname.startsWith(crm.pathname)
        if (!replaceExternal || anotherWorkspace) {
          throw new ConflictException('A different Wazzup webhook is already configured')
        }
      }
      const subscriptions = Object.fromEntries(
        Object.entries(config.subscriptions ?? {}).map(([name, enabled]) => [name, isEnabled(enabled)]),
      )
      const result = await fetch(webhooksEndpoint, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({
          webhooksUri: callbackUrl(tenantId, connection.channelId),
          subscriptions: { ...subscriptions, messagesAndStatuses: true },
        }),
        redirect: 'error',
        signal: AbortSignal.timeout(5500),
      })
      if (!result.ok || this.classify(tenantId, connection.channelId, await this.readConfig(headers)) !== 'active') {
        throw new Error()
      }
      return { enabled: true }
    } catch (error) {
      if (error instanceof ConflictException) throw error
      throw new BadGatewayException('Unable to enable Wazzup incoming chats')
    }
  }

  private async partnerConfig(tenantId: string, connection: WazzupCredentials) {
    const token = await this.oauth.accessToken(tenantId, connection)
    const { data } = await partnerRequest(token, 'webhooks', partnerSubscriptions)
    return { data, token, url: `${callbackUrl(tenantId, connection.channelId)}/partner` }
  }

  async receivePartner(tenantId: string, token: string, body: unknown) {
    const connection = await this.authenticate(tenantId, token)
    if (!connection.oauthExpiresAt) throw new NotFoundException()
    const envelope = z.object({ event: z.string(), data: z.array(z.unknown()) }).safeParse(body)
    if (!envelope.success) return { ok: true }
    const { event, data } = envelope.data
    if (event === 'message.add') {
      const messages = data.flatMap((candidate) => {
        const parsed = partnerMessage.safeParse(candidate)
        if (!parsed.success) return []
        const item = parsed.data
        const contact =
          item.direction === 'inbound' && item.sender?.chat_type === 'whatsapp' ? item.sender : item.recipient
        return [
          {
            channelId: item.channel_id,
            messageId: item.message_id,
            chatId: (contact.chat_id ?? contact.phone)?.replace(/^\+/, ''),
            chatType: contact.chat_type,
            isEcho: item.direction === 'outbound',
            dateTime: new Date(item.timestamp).toISOString(),
            status: item.status,
            text: item.text,
            type: item.attachment ? 'attachment' : 'text',
            contact: { name: contact.name, avatarUri: contact.avatar },
          },
        ]
      })
      return this.processMessages(tenantId, connection.channelId, { messages })
    }
    if (event === 'message.edit' || event === 'message.delete') {
      for (const candidate of data) {
        const parsed = z.object({ message_id: z.string().uuid(), text: z.string().nullish() }).safeParse(candidate)
        if (!parsed.success) continue
        const deleted = event === 'message.delete'
        await this.prisma.wazzupChatPreview.updateMany({
          where: { tenantId, channelId: connection.channelId, messageId: parsed.data.message_id, deleted: false },
          data: { text: deleted ? null : parsed.data.text?.replace(/\s+/g, ' ').trim().slice(0, 250) || null, deleted },
        })
      }
    }
    return { ok: true }
  }

  private headers(tenantId: string, { encryptedKey }: WazzupCredentials) {
    return {
      Authorization: `Bearer ${decrypt(encryptedKey, `wazzup:${tenantId}`)}`,
      'Content-Type': 'application/json',
    }
  }

  private async readConfig(headers: ReturnType<WazzupIntakeService['headers']>) {
    const result = await fetch(webhooksEndpoint, { headers, redirect: 'error', signal: AbortSignal.timeout(3500) })
    if (!result.ok) throw new Error()
    return webhookConfig.parse(await result.json())
  }

  private classify(tenantId: string, channelId: string, config: z.infer<typeof webhookConfig>): WebhookStatus {
    if (!config.webhooksUri) return 'inactive'
    if (
      config.webhooksUri === callbackUrl(tenantId, channelId) &&
      isEnabled(config.subscriptions?.messagesAndStatuses)
    ) {
      return 'active'
    }
    return config.webhooksUri.startsWith(webhookBase(tenantId)) ? 'inactive' : 'conflict'
  }

  private async authenticate(tenantId: string, token: string) {
    if (!/^[a-z0-9]{1,40}$/.test(tenantId) || !/^[0-9a-f]{64}$/.test(token)) throw new NotFoundException()
    const where = { tenantId, tenant: { status: 'ACTIVE' as const } }
    const connection = await this.prisma.tenantWazzupConnection.findFirst({
      where,
      select: { channelId: true, oauthExpiresAt: true },
    })
    if (
      !connection ||
      !timingSafeEqual(Buffer.from(token), Buffer.from(webhookToken(tenantId, connection.channelId)))
    ) {
      throw new NotFoundException()
    }
    return connection
  }

  async receive(tenantId: string, token: string, body: unknown) {
    const connection = await this.authenticate(tenantId, token)
    if (connection.oauthExpiresAt) return { ok: true }
    return this.processMessages(tenantId, connection.channelId, body)
  }

  private async processMessages(tenantId: string, channelId: string, body: unknown) {
    const parsed = z.object({ messages: z.array(z.unknown()).optional() }).safeParse(body)
    const dialogs = new Map<string, InboundDialog>()
    const previews: PreviewEvent[] = []
    for (const candidate of parsed.data?.messages ?? []) {
      const { success, data } = message.safeParse(candidate)
      if (!success || data.channelId !== channelId || data.type === 'system') continue
      const receivedAt = Date.parse(data.dateTime ?? '')
      const text = data.text?.replace(/\s+/g, ' ').trim().slice(0, 250) || null
      if (
        data.messageId &&
        Number.isFinite(receivedAt) &&
        data.status !== 'error' &&
        (text || (data.type && data.type !== 'text') || data.isEdited || data.isDeleted)
      ) {
        previews.push({
          phone: data.chatId,
          messageId: data.messageId,
          sentAt: new Date(receivedAt),
          text,
          edited: data.isEdited === true,
          deleted: data.isDeleted === true,
        })
      }
      if (data.isEcho || data.isEdited || data.isDeleted) continue
      const previous = dialogs.get(data.chatId)
      const name = data.contact?.name
      dialogs.set(data.chatId, {
        contactName: name && name.replace(/^\+/, '') !== data.chatId ? name : previous?.contactName,
        messageId: data.messageId ?? previous?.messageId,
        avatarUrl: trustedAvatar(data.contact?.avatarUri) ?? previous?.avatarUrl,
        receivedAt: Math.max(previous?.receivedAt ?? 0, Number.isFinite(receivedAt) ? receivedAt : 0),
      })
    }
    if (dialogs.size || previews.length) await this.save(tenantId, channelId, dialogs, previews)
    return { ok: true }
  }

  private async save(
    tenantId: string,
    channelId: string,
    dialogs: Map<string, InboundDialog>,
    previews: PreviewEvent[],
  ) {
    const notices: WorkspaceDealEvent[] = []
    await this.prisma.$transaction(
      async (tx) => {
        // Serialize webhook deliveries and share the lock used by deal numbering.
        await tx.$queryRaw`SELECT id FROM "Tenant" WHERE id = ${tenantId} FOR NO KEY UPDATE`
        const connection = await tx.tenantWazzupConnection.findFirst({
          where: { tenantId, tenant: { status: 'ACTIVE' } },
          select: { channelId: true },
        })
        if (connection?.channelId !== channelId) return
        for (const { phone, messageId, sentAt, text, edited, deleted } of previews) {
          const key = { tenantId, channelId, phone }
          const where = { tenantId_channelId_phone: key }
          const known = await tx.wazzupChatPreview.findUnique({ where })
          if (known?.messageId === messageId) {
            if (!known.deleted && (edited || deleted)) {
              await tx.wazzupChatPreview.update({ where, data: { text: deleted ? null : text, deleted } })
            }
          } else if (!edited && (!known || sentAt >= known.sentAt)) {
            const data = { messageId, sentAt, text: deleted ? null : text, deleted }
            await tx.wazzupChatPreview.upsert({ where, create: { ...key, ...data }, update: data })
          }
        }
        for (const [phone, { contactName, avatarUrl, receivedAt, messageId }] of dialogs) {
          const where = { tenantId_channelId_phone: { tenantId, channelId, phone } }
          const known = await tx.wazzupInboundDialog.findUnique({ where })
          if (known && avatarUrl) await tx.wazzupInboundDialog.update({ where, data: { avatarUrl } })

          const [matched] = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM "Contact" WHERE "tenantId" = ${tenantId} AND "deletedAt" IS NULL
          AND regexp_replace("phone", '[+ .()-]', '', 'g') = ${phone}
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

          if (!active && !latest?.archivedAt && (reopen || (!known && !lost))) {
            const pipeline = await tx.pipeline.findFirst({ where: { tenantId, isDefault: true }, select: { id: true } })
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
            const target = await resolveRoutedStageWith(tx, tenantId, stage.id)
            if (!target) throw new ConflictException('WhatsApp intake route is invalid')
            if (reopen) {
              await tx.deal.updateMany({
                where: { tenantId, id: reopen.id, archivedAt: null, deletedAt: null, updatedAt: reopen.updatedAt },
                data: target,
              })
            } else {
              const owner = await tx.user.findFirst({
                where: { tenantId, deletedAt: null, role: { tenantId, name: 'ADMIN' } },
                orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
                select: { id: true },
              })
              if (!owner) throw new ConflictException('Workspace has no active administrator')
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
  }
}
