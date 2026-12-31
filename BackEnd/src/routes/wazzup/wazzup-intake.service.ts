import { InboxStore, laterStatus, outboundFields, InboundDialog, HistoryEvent, PreviewEvent } from '../inbox/store'


import { isSystemEcho } from '../auth/phone-utils'
import { wazzupFetch } from './wazzup-fetch'
import { BadGatewayException, ConflictException, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common'
import { EventEmitter2 } from '@nestjs/event-emitter'

import { createHmac, randomUUID, timingSafeEqual } from 'crypto'
import { z } from 'zod'
import type { SendOptions } from './wazzup-media'

import envConfig from 'src/common/config'
import { decrypt } from 'src/common/crypto/ai-key-cipher'
import { PrismaService } from 'src/common/services/prisma.service'



import { partnerRequest, WazzupOAuthService } from './wazzup-oauth.service'
import { toWazzupMessagePayload, WAZZUP_MESSAGE_EVENT, WAZZUP_READ_EVENT, WazzupMessageEvent } from './wazzup-message.event'


function partnerMediaType(attachment: unknown) {
  if (!attachment) return 'text'
  const mime = z.object({ mimetype: z.string() }).safeParse(attachment)
  const category = mime.success ? mime.data.mimetype.split('/')[0] : ''
  return ['image', 'video', 'audio'].includes(category) ? category : 'document'
}

const partnerEvents = ['message.add', 'message.edit', 'message.delete', 'message.status_update']
const partnerSubscriptions = z.object({
  data: z.array(z.object({ id: z.string(), url: z.string(), event: z.string() })),
})
// Wazzup may omit optional fields entirely for a plain text delivery.
// Only recipient identifies the conversation. A sender can be a group member.
const partyId = z
  .union([z.string(), z.number().int().positive().transform(String)])
  .nullish()
  .catch(null)
const partnerMessage = z.object({
  message_id: z.string().uuid(),
  channel_id: z.string().uuid(),
  quoted_message_id: z.string().uuid().nullish().catch(null),
  direction: z.enum(['inbound', 'outbound']),
  timestamp: z.number().int().nonnegative().max(8.64e15),
  status: z.string().nullish(),
  text: z.string().nullish(),
  attachment: z.unknown().optional(),
  recipient: z.object({
    chat_type: z.string(),
    chat_id: partyId,
    phone: partyId,
    name: z.string().nullish().catch(null),
    avatar: z.string().max(1024).nullish().catch(null),
  }),
})

function partnerPhone(contact: z.infer<typeof partnerMessage>['recipient']) {
  if (contact.chat_type !== 'whatsapp') return undefined
  for (const value of [contact.chat_id, contact.phone]) {
    const number = value?.replace(/^\+/, '').replace(/@s\.whatsapp\.net$/, '')
    if (number && /^[1-9]\d{7,14}$/.test(number)) return number
  }
  return undefined
}

const stageName = 'Новые из WhatsApp'
const maxMessageText = 4096
const webhooksEndpoint = 'https://api.wazzup24.com/v3/webhooks'
const webhookConfig = z.object({
  webhooksUri: z.string().nullish(),
  subscriptions: z.record(z.string(), z.union([z.boolean(), z.literal('true'), z.literal('false')])).nullish(),
})

export type WebhookStatus = 'active' | 'inactive' | 'conflict' | 'unreachable' | 'unavailable'
type WazzupCredentials = { channelId: string; encryptedKey: string; oauthExpiresAt?: Date | null }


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
  fileName: z.string().max(255).nullish().catch(null),
  mimeType: z.string().max(100).nullish().catch(null),
  fileSize: z.number().int().nonnegative().max(2147483647).nullish().catch(null),
  quotedMessage: z.object({ messageId: z.string().uuid() }).nullish().catch(null),
  refMessageId: z.string().uuid().nullish().catch(null),
  text: z.string().nullish().catch(undefined),
  status: z.string().optional(),
  dateTime: z.string().optional(),
  isEdited: z.boolean().optional(),
  isDeleted: z.boolean().optional(),
  type: z.string().optional(),
  contentUri: z.string().max(2048).nullish().catch(undefined),
  mediaUrl: z.string().max(2048).nullish().catch(undefined),
  contact: z
    .object({
      name: z.string().trim().min(1).max(100).nullish().catch(undefined),
      avatarUri: z.string().max(1024).nullish(),
    })
    .nullish(),
})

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

// Delivery statuses only move forward: a re-delivered original event carries
// the old `sent` status and must not roll back a stored `read`.
const statusReceipt = z.object({
  messageId: z.string().uuid(),
  status: z.enum(['accepted', 'sent', 'error', 'failed', 'delivered', 'read', 'edited']),
})
const partnerReceipt = z.object({
  message_id: z.string().uuid().nullish(),
  request_id: z.string().uuid().nullish(),
  status: z.enum(['accepted', 'sent', 'failed', 'delivered', 'read']),
})
function mediaUrl(value?: string | null) {
  if (!value || value.length > 2048) return null
  try {
    const url = new URL(value)
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null
  } catch {
    return null
  }
}

function attachmentUrl(value: unknown) {
  if (!value || typeof value !== 'object') return null
  const candidate = value as Record<string, unknown>
  const url = [candidate.contentUri, candidate.content_uri, candidate.url, candidate.link].find(
    (item): item is string => typeof item === 'string',
  )
  return mediaUrl(url)
}

@Injectable()
export class WazzupIntakeService {
  private readonly logger = new Logger(WazzupIntakeService.name)

  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly events?: EventEmitter2,
    @Optional() private readonly oauth?: WazzupOAuthService,
  ) {this.store=new InboxStore(prisma,events)}
  private readonly store:InboxStore

  notifyRead(tenantId: string, userId: string) {
    this.events?.emit(WAZZUP_READ_EVENT, { tenantId, userId })
  }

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
      const result = await wazzupFetch(webhooksEndpoint, {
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

  async send(tenantId: string, connection: WazzupCredentials, phone: string, text: string, options: SendOptions = {}) {
    const { media, replyToMessageId } = options
    const token =
      connection.oauthExpiresAt && this.oauth
        ? await this.oauth.accessToken(tenantId, connection)
        : decrypt(connection.encryptedKey, `wazzup:${tenantId}`)
    // The row id doubles as crmMessageId, so Wazzup recognizes the CRM origin
    // of the message and the echo can reuse the same row.
    const id = options.crmMessageId ?? randomUUID()
    if (connection.oauthExpiresAt)
      return this.sendPartner(tenantId, connection.channelId, token, id, phone, text, options)
    let messageId: string
    try {
      const response = await fetch('https://api.wazzup24.com/v3/message', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          channelId: connection.channelId,
          chatId: phone,
          chatType: 'whatsapp',
          ...(media ? { contentUri: media.url } : { text }),
          ...(replyToMessageId && { refMessageId: replyToMessageId }),
          crmMessageId: id,
        }),
        redirect: 'error',
        signal: AbortSignal.timeout(5500),
      })
      if (!response.ok) throw new Error()
      messageId = z.object({ messageId: z.string().min(1) }).parse(await response.json()).messageId
    } catch {
      throw new BadGatewayException('Unable to send WhatsApp message')
    }
    return this.store.sent(tenantId,connection,phone,text,options,id,messageId)
  }
  private async sendPartner(
    tenantId: string,
    channelId: string,
    token: string,
    id: string,
    phone: string,
    text: string,
    options: SendOptions,
  ) {
    const { media, replyToMessageId, authorId } = options
    const sentAt = new Date()
    const result = await partnerRequest(
      token,
      'messages',
      z.object({ data: z.object({ request_id: z.string().uuid() }) }),
      'POST',
      {
        channel_id: channelId,
        ext_message_id: id,
        recipient: { chat_type: 'whatsapp', chat_id: phone },
        ...(media
          ? { attachment: { url: media.url, name: media.name, mimetype: media.mimetype, size: media.size } }
          : { text }),
        ...(replyToMessageId && { quoted_message_id: replyToMessageId }),
      },
    )
    const requestId = result.data.request_id
    const stored = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Tenant" WHERE id = ${tenantId} FOR NO KEY UPDATE`
      const scope = { tenantId, channelId, requestId }
      const early = await tx.wazzupRequest.findUnique({ where: { tenantId_channelId_requestId: scope } })
      await tx.wazzupRequest.deleteMany({
        where: { tenantId, channelId, OR: [{ requestId }, { createdAt: { lt: new Date(Date.now() - 86400000) } }] },
      })
      const messageId = early?.messageId ?? 'request:' + requestId
      const where = { tenantId_channelId_messageId: { tenantId, channelId, messageId } }
      const existing = await tx.wazzupMessage.findUnique({ where })
      if (existing) {
        if (existing.phone !== phone || existing.direction !== 'outbound')
          throw new BadGatewayException('Unexpected Wazzup recipient')
        if (existing.deleted) return existing
        return tx.wazzupMessage.update({
          where,
          data: {
            status: laterStatus(existing.status, early?.status ?? 'accepted'),
            authorId,
            replyToMessageId,
            ...(!existing.edited && !existing.text && outboundFields(text, options)),
          },
        })
      }
      return tx.wazzupMessage.create({
        data: {
          id,
          tenantId,
          channelId,
          phone,
          messageId,
          direction: 'outbound',
          ...outboundFields(text, options),
          sentAt,
          status: early?.status ?? 'accepted',
        },
      })
    })
    this.events?.emit(WAZZUP_MESSAGE_EVENT, this.store.messageNotice(stored))
    return toWazzupMessagePayload(stored)
  }

  private async partnerStatuses(tenantId: string, channelId: string, data: unknown[]) {
    const changed: WazzupMessageEvent[] = []
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Tenant" WHERE id = ${tenantId} FOR NO KEY UPDATE`
      const current = await tx.tenantWazzupConnection.findFirst({
        where: { tenantId, tenant: { status: 'ACTIVE' } },
        select: { channelId: true },
      })
      if (current?.channelId !== channelId) return
      const key = (messageId: string) => ({ tenantId_channelId_messageId: { tenantId, channelId, messageId } })
      for (const candidate of data) {
        const receipt = partnerReceipt.safeParse(candidate)
        if (!receipt.success) continue
        const { request_id: requestId, message_id: messageId, status } = receipt.data
        if (!requestId && !messageId) continue
        const pending = requestId ? await tx.wazzupMessage.findUnique({ where: key('request:' + requestId) }) : null
        const echo = messageId ? await tx.wazzupMessage.findUnique({ where: key(messageId) }) : null
        const row = echo ?? pending
        // A message.add echo may already exist even if POST has not returned.
        if (!pending && requestId) {
          const scope = { tenantId, channelId, requestId }
          const where = { tenantId_channelId_requestId: scope }
          const early = await tx.wazzupRequest.findUnique({ where })
          const values = {
            messageId: messageId ?? early?.messageId ?? null,
            status: laterStatus(early?.status ?? null, status) ?? status,
          }
          await tx.wazzupRequest.upsert({ where, create: { ...scope, ...values }, update: values })
        }
        if (!row || row.direction !== 'outbound' || (pending && row.phone !== pending.phone)) continue
        const next = laterStatus(laterStatus(row.status, pending?.status ?? null), status)
        if (echo && pending) {
          // Drop only the local placeholder once the provider's own row exists.
          if (messageId)
            await tx.campaignRecipient.updateMany({
              where: {
                tenantId,
                OR: [{ id: pending.id }, { messageId: pending.messageId }],
                phone: pending.phone,
                campaign: { tenantId, channelId },
              },
              data: { messageId },
            })
          await tx.wazzupMessage.delete({ where: key(pending.messageId) })
        } else if (next === row.status && (!messageId || messageId === row.messageId)) continue
        const stored = await tx.wazzupMessage.update({
          where: key(row.messageId),
          data: {
            status: next,
            ...(messageId && { messageId }),
            ...(echo && pending && { authorId: pending.authorId, replyToMessageId: pending.replyToMessageId }),
            ...(echo &&
              pending &&
              !echo.edited &&
              !echo.deleted && {
                text: echo.text ?? pending.text,
                mediaUrl: echo.mediaUrl ?? pending.mediaUrl,
                type: pending.type,
                assetId: pending.assetId,
                mediaName: pending.mediaName,
                mediaBytes: pending.mediaBytes,
                mediaMime: pending.mediaMime,
              }),
          },
        })
        changed.push(this.store.messageNotice(stored))
      }
    })
    for (const notice of changed) this.events?.emit(WAZZUP_MESSAGE_EVENT, notice)
    return { ok: true }
  }

  async changeOutgoing(tenantId: string, connection: WazzupCredentials, messageId: string, text?: string) {
    const method = text === undefined ? 'DELETE' : 'PATCH'
    const partner = Boolean(connection.oauthExpiresAt)
    const token =
      partner && this.oauth
        ? await this.oauth.accessToken(tenantId, connection)
        : decrypt(connection.encryptedKey, `wazzup:${tenantId}`)
    const base = partner ? 'https://tech.wazzup24.com/v2/messages/' : 'https://api.wazzup24.com/v3/message/'
    try {
      const result = await wazzupFetch(base + messageId, {
        method,
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: text === undefined ? undefined : JSON.stringify({ text }),
        signal: AbortSignal.timeout(5500),
        redirect: 'error',
      })
      if (!result.ok) throw new Error()
    } catch {
      throw new BadGatewayException('Wazzup rejected the message change')
    }
    return this.store.changed(tenantId,connection,messageId,text)
  }
  async receivePartner(tenantId: string, token: string, body: unknown) {
    const connection = await this.authenticate(tenantId, token)
    if (!connection.oauthExpiresAt) throw new NotFoundException()
    const envelope = z.object({ event: z.string(), data: z.array(z.unknown()) }).safeParse(body)
    if (!envelope.success) return { ok: true }
    const { event, data } = envelope.data
    if (event === 'message.status_update') return this.partnerStatuses(tenantId, connection.channelId, data)
    if (event === 'message.add') {
      const messages = data.flatMap((candidate) => {
        const parsed = partnerMessage.safeParse(candidate)
        if (!parsed.success) {
          const fields = parsed.error.issues.map((issue) => issue.path.join('.')).slice(0, 6)
          this.logger.warn({ event: 'wazzup.invalid_message_fields', fields })
          return []
        }
        const item = parsed.data
        // In a group, sender identifies a participant, not the conversation.
        const attachment = z
          .object({ name: z.string(), mimetype: z.string(), size: z.number() })
          .safeParse(item.attachment).data
        const contact = item.recipient
        const chatId = partnerPhone(contact)
        if (!chatId) return []
        return [
          {
            channelId: item.channel_id,
            messageId: item.message_id,
            chatId,
            chatType: contact.chat_type,
            isEcho: item.direction === 'outbound',
            dateTime: new Date(item.timestamp).toISOString(),
            status: item.status ?? undefined,
            text: item.text,
            type: partnerMediaType(item.attachment),
            refMessageId: item.quoted_message_id,
            fileName: attachment?.name,
            mimeType: attachment?.mimetype,
            fileSize: attachment?.size,
            mediaUrl: attachmentUrl(item.attachment),
            contact: { name: contact.name, avatarUri: contact.avatar },
          },
        ]
      })
      return this.processMessages(tenantId, connection.channelId, { messages })
    }
    if (event === 'message.edit' || event === 'message.delete') {
      const changed: WazzupMessageEvent[] = []
      for (const candidate of data) {
        const parsed = z.object({ message_id: z.string().uuid(), text: z.string().nullish() }).safeParse(candidate)
        if (!parsed.success) continue
        const deleted = event === 'message.delete'
        const known = await this.prisma.wazzupMessage.findUnique({
          where: {
            tenantId_channelId_messageId: {
              tenantId,
              channelId: connection.channelId,
              messageId: parsed.data.message_id,
            },
          },
        })
        await this.prisma.wazzupChatPreview.updateMany({
          where: { tenantId, channelId: connection.channelId, messageId: parsed.data.message_id, deleted: false },
          data: { deleted },
        })
        if (!known) continue
        // Conditional write: an overlapping edit only lands if the row is still
        // alive when the update runs, so a racing delete can never be undone.
        const { count } = await this.prisma.wazzupMessage.updateMany({
          where: deleted ? { id: known.id } : { id: known.id, deleted: false },
          data: deleted ? { deleted: true } : { edited: true },
        })
        if (!count) continue
        const stored = await this.prisma.wazzupMessage.findUnique({ where: { id: known.id } })
        if (
          stored &&
          (stored.text !== known.text || stored.deleted !== known.deleted || stored.edited !== known.edited)
        )
          changed.push(this.store.messageNotice(stored))
      }
      for (const notice of changed) this.events?.emit(WAZZUP_MESSAGE_EVENT, notice)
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
    const result = await wazzupFetch(webhooksEndpoint, {
      headers,
      redirect: 'error',
      signal: AbortSignal.timeout(3500),
    })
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
    const parsed = z
      .object({
        messages: z.array(z.unknown()).optional(),
        statuses: z.array(z.unknown()).optional(),
      })
      .safeParse(body)
    const statuses = (parsed.data?.statuses ?? []).flatMap((candidate) => {
      const receipt = statusReceipt.safeParse(candidate)
      return receipt.success ? [receipt.data] : []
    })
    const dialogs = new Map<string, InboundDialog>()
    const previews: PreviewEvent[] = []
    const entries: HistoryEvent[] = []
    for (const candidate of parsed.data?.messages ?? []) {
      const { success, data } = message.safeParse(candidate)
      if (
        !success ||
        data.channelId !== channelId ||
        data.type === 'system' ||
        data.status === 'error' ||
        data.status === 'failed'
      )
        continue
      const receivedAt = Date.parse(data.dateTime ?? '')
      if(data.isEcho && isSystemEcho(data.text)) continue
      const fullText = data.text?.trim().slice(0, maxMessageText) || null
      const text = fullText?.replace(/\s+/g, ' ').slice(0, 250) || null
      if (data.messageId && Number.isFinite(receivedAt)) {
        entries.push({
          messageId: data.messageId,
          phone: data.chatId,
          direction: data.isEcho ? 'outbound' : 'inbound',
          type: data.type ?? 'text',
          text: fullText,
          mediaUrl: mediaUrl(data.contentUri ?? data.mediaUrl),
          replyToMessageId: data.refMessageId ?? data.quotedMessage?.messageId,
          mediaName: data.fileName,
          mediaMime: data.mimeType,
          mediaBytes: data.fileSize,
          status: data.status ?? null,
          sentAt: new Date(receivedAt),
          edited: data.isEdited === true,
          deleted: data.isDeleted === true,
        })
      }
      if (
        data.messageId &&
        Number.isFinite(receivedAt) &&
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
    if (dialogs.size || previews.length || entries.length || statuses.length)
      await this.store.save(tenantId, channelId, dialogs, previews, entries, statuses)
    return { ok: true }
  }

}
