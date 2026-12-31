import { EventEmitter2 } from '@nestjs/event-emitter'
import { CHAT_WINDOW_EVENT } from '../inbox/events'
import { indexInbound, outboundId } from './message-index'
import { conversationKey } from '../inbox/delta'
import { InboxStore } from '../inbox/store'
import { selection } from '../inbox/channel'
import {
  BadRequestException,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  HttpCode,
  Post,
  Query,
  RawBodyRequest,
  Req,
} from '@nestjs/common'
import type { Request } from 'express'
import { createHmac, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import env from 'src/common/config'
import { encrypt } from 'src/common/crypto/ai-key-cipher'
import { PrismaService } from 'src/common/services/prisma.service'

import { recordStatus } from './billing'

const item = z.object({ id: z.string().min(1).max(512) }).passthrough()
const packet = z.object({
  object: z.literal('whatsapp_business_account'),
  entry: z.array(
    z.object({
      id: z.string(),
      changes: z.array(
        z.object({
          field: z.enum(['messages', 'smb_message_echoes']),
          value: z.object({
            metadata: z.object({ phone_number_id: z.string() }),
            messages: z.array(item).optional(),
            contacts: z
              .array(
                z.object({
                  wa_id: z.string().optional(),
                  profile: z.object({ name: z.string().optional() }).optional(),
                }),
              )
              .optional(),
            message_echoes: z.array(item).optional(),
            statuses: z.array(item.extend({ status: z.string().max(64) })).optional(),
          }),
        }),
      ),
    }),
  ),
})

@Controller('meta-whatsapp/webhook')
export class MetaWebhook {
  constructor(
    private readonly db: PrismaService,
    private readonly store: InboxStore,
    private readonly bus: EventEmitter2,
  ) {}
  @Get()
  verify(
    @Query('hub.mode') mode: string,
    @Query('hub.verify_token') token: string,
    @Query('hub.challenge') challenge: string,
  ) {
    if (
      mode !== 'subscribe' ||
      !env.META_VERIFY_TOKEN ||
      token !== env.META_VERIFY_TOKEN ||
      typeof challenge !== 'string' ||
      !/^\d{1,128}$/.test(challenge)
    )
      throw new ForbiddenException()
    return challenge
  }
  @Post()
  @HttpCode(200)
  post(@Req() req: RawBodyRequest<Request>, @Headers('x-hub-signature-256') signature: string) {
    return this.receive(req.rawBody, signature)
  }
  async receive(raw: Buffer, signature: string) {
    if (!raw || !env.META_APP_SECRET || !/^sha256=[0-9a-f]{64}$/.test(signature ?? '')) throw new ForbiddenException()
    const mac = createHmac('sha256', env.META_APP_SECRET).update(raw).digest()
    if (!timingSafeEqual(mac, Buffer.from(signature.slice(7), 'hex'))) throw new ForbiddenException()
    const parsed = packet.safeParse(JSON.parse(raw.toString()))
    if (!parsed.success) throw new BadRequestException()
    for (const entry of parsed.data.entry) {
      for (const { value, field } of entry.changes) {
        const link = await this.db.metaWhatsappConnection.findFirst({
          where: { wabaId: entry.id, phoneNumberId: value.metadata.phone_number_id, tenant: { status: 'ACTIVE' } },
          select: { id: true, tenantId: true },
        })
        if (!link) continue
        const { tenantId, id: connectionId } = link
        for (const status of value.statuses ?? []) {
          await recordStatus(this.db, tenantId, value.metadata.phone_number_id, status)
        }
        const events = [
          ...(field === 'messages' ? (value.messages ?? []) : []).map((message) => ({
            ...indexInbound(tenantId, connectionId, message),
            eventKey: 'message:' + message.id,
            payload: { ...message, contactName: value.contacts?.find((c) => c.wa_id === message.from)?.profile?.name },
          })),
          ...(field === 'smb_message_echoes' ? (value.message_echoes ?? []) : []).map((message) => ({
            stanzaId: outboundId(message.id),
            peerKey: typeof message.to === 'string' ? conversationKey(tenantId, connectionId, message.to) : undefined,
            eventKey: 'out:' + message.id,
            payload: message,
          })),
          ...(value.statuses ?? []).map((status) => ({
            eventKey: 'status:' + status.status + ':' + status.id,
            payload: status,
          })),
        ]
        if (!events.length) continue
        const saved = await this.db.metaWhatsappEvent.createMany({
          skipDuplicates: true,
          data: events.map(({ eventKey, payload, ...index }) => ({
            ...index,
            tenantId,
            connectionId,
            eventKey,
            encryptedPayload: encrypt(JSON.stringify(payload), 'meta-event:' + tenantId + ':' + connectionId),
          })),
        })
        if (!value.statuses?.length && !value.messages?.length) continue
        const s = await selection(this.db, tenantId)
        if (s?.hybrid !== connectionId) continue
        // Astra owns inbound chat history. A delayed Meta confirmation only
        // refreshes the route, never triggers another lead or notification.
        if (saved.count && field === 'messages') {
          const peers = new Set(
            (value.messages ?? []).filter((m) => indexInbound(tenantId, connectionId, m).peerKey).map((m) => m.from),
          )
          for (const phone of peers) this.bus.emit(CHAT_WINDOW_EVENT, { tenantId, channelId: s.channelId, phone })
        }
        if (value.statuses?.length) {
          const sent = await this.db.metaWhatsappEvent.findMany({
            where: {
              tenantId,
              connectionId,
              inboxChannel: s.channelId,
              eventKey: { in: value.statuses.map((x) => 'out:' + x.id) },
            },
            select: { eventKey: true, stanzaId: true },
          })
          const ids = new Map(sent.map((x) => [x.eventKey, x.stanzaId]))
          const updates = value.statuses.flatMap(({ id, status }) => {
            const messageId = ids.get('out:' + id)
            return messageId && ['sent', 'delivered', 'read', 'failed'].includes(status) ? [{ messageId, status }] : []
          })
          if (updates.length) await this.store.save(tenantId, s.channelId, new Map(), [], [], updates)
        }
      }
    }
    return { ok: true }
  }
}
