import { ConflictException, Injectable } from '@nestjs/common'
import { z } from 'zod'
import { PrismaService } from 'src/common/services/prisma.service'
import { decrypt } from 'src/common/crypto/ai-key-cipher'
import { graph } from '../meta-whatsapp/meta.service'
import { MetaInbox } from '../meta-whatsapp/inbox'
import { day, outboundId } from '../meta-whatsapp/message-index'
import { phone as normalize } from '../whatsapp-calls/astra'
import { lineId } from './astra'
import { active, Channel, Delivery, section, selection } from './channel'
import { conversationKey } from './delta'
import { InboxStore } from './store'
import type { ChatMessage } from './events'

type Reader = Pick<PrismaService, 'metaWhatsappConnection'>
export async function matchingLine(db: Reader, c: Channel) {
  if (c.provider !== 'astra' || !c.ready || !normalize(c.phone)) return
  const lines = await db.metaWhatsappConnection.findMany({
    where: { tenantId: c.tenantId },
    select: { id: true, displayPhone: true },
  })
  const matches = lines.filter((l) => normalize(l.displayPhone) === normalize(c.phone))
  return matches.length === 1 ? matches[0].id : undefined
}

@Injectable()
export class HybridInbox {
  constructor(
    private db: PrismaService,
    private meta: MetaInbox,
    private store: InboxStore,
  ) {}

  async configure(tenantId: string, channelId: string, connectionId: string | null) {
    const c = await active(this.db, tenantId)
    if (c.provider !== 'astra' || c.channelId !== channelId) throw new ConflictException()
    if (connectionId) await this.verify(c, connectionId)
    await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Tenant" WHERE id=${tenantId} FOR NO KEY UPDATE`
      const latest = await active(tx, tenantId)
      const saved = await selection(tx, tenantId)
      if (
        !saved ||
        latest.channelId !== channelId ||
        latest.hybrid !== c.hybrid ||
        (connectionId && (await matchingLine(tx, latest)) !== connectionId)
      )
        throw new ConflictException()
      if (connectionId) saved.hybrid = connectionId
      else delete saved.hybrid
      await tx.workspaceSetting.update({ where: { tenantId_section: { tenantId, section } }, data: { value: saved } })
    })
    return { ok: true }
  }

  private async verify(c: Channel, id: string) {
    const { tenantId } = c
    if ((await matchingLine(this.db, c)) !== id) throw new ConflictException('Check WhatsApp numbers')
    await lineId(this.db, c)
    const link = await this.db.metaWhatsappConnection.findFirstOrThrow({ where: { tenantId, id } })
    const token = decrypt(link.encryptedToken, 'meta:' + tenantId + ':' + link.phoneNumberId)
    const live = await graph(
      link.phoneNumberId + '?fields=display_phone_number,status,is_on_biz_app,platform_type',
      z.object({
        display_phone_number: z.string(),
        status: z.string(),
        is_on_biz_app: z.boolean().optional(),
        platform_type: z.string().optional(),
      }),
      token,
    )
    if (
      live.status !== 'CONNECTED' ||
      !live.is_on_biz_app ||
      live.platform_type !== 'CLOUD_API' ||
      normalize(live.display_phone_number) !== c.phone
    )
      throw new ConflictException('Check Meta Coexistence')
    await this.meta.indexRecent(tenantId, id)
  }

  async window(c: Channel, phone: string) {
    const { tenantId, hybrid: connectionId } = c
    if (!connectionId) return
    if (!c.ready || (await matchingLine(this.db, c)) !== connectionId)
      throw new ConflictException('Check hybrid connection')
    const peerKey = conversationKey(tenantId, connectionId, phone)
    const now = Date.now()
    const last = await this.db.metaWhatsappEvent.findFirst({
      where: {
        tenantId,
        connectionId,
        peerKey,
        eventKey: { startsWith: 'message:' },
        inboundAt: { gt: new Date(now - day), lte: new Date(now) },
      },
      orderBy: { inboundAt: 'desc' },
      select: { id: true, inboundAt: true },
    })
    return { peerKey, connectionId, event: last?.id, until: last?.inboundAt ? last.inboundAt.getTime() + day : 0 }
  }

  async route(c: Channel, phone: string) {
    if (!c.hybrid) return
    try {
      return { until: (await this.window(c, phone))!.until }
    } catch (error) {
      if (error instanceof ConflictException) return { blocked: true }
      throw error
    }
  }

  async send(command: Delivery, astra: () => Promise<ChatMessage>) {
    const { channel: c, phone, options, id, text } = command
    const { tenantId, channelId } = c
    const { event, peerKey, connectionId } = (await this.window(c, phone))!
    // No retry on another transport after an ambiguous Graph response.
    if (!event) return astra()
    await lineId(this.db, c)
    let quote: string | undefined
    if (options.replyToMessageId) {
      const row = await this.db.metaWhatsappEvent.findFirst({
        where: {
          tenantId,
          connectionId,
          peerKey,
          stanzaId: options.replyToMessageId,
          OR: [{ eventKey: { startsWith: 'message:' } }, { eventKey: { startsWith: 'out:' } }],
        },
        select: { eventKey: true },
      })
      if (!row) throw new ConflictException({ code: 'META_QUOTE_UNAVAILABLE', message: 'Meta quote unavailable' })
      quote = row.eventKey.slice(row.eventKey.indexOf(':') + 1)
    }
    const media = options.media
    if (media && !media.assetId) throw new ConflictException('Missing attachment')
    const asset = media ? await this.db.wazzupAsset.findFirstOrThrow({ where: { tenantId, id: media.assetId } }) : null
    const file =
      asset && media ? { buffer: Buffer.from(asset.data), originalname: media.name, mimetype: asset.mime } : undefined
    const key = await this.meta.send(tenantId, event, { text, voice: String(media?.type === 'voice') }, file, {
      connectionId,
      phone,
      channelId,
      quote,
      validate: async () => {
        const live = await active(this.db, tenantId)
        if (
          live.channelId !== channelId ||
          live.hybrid !== connectionId ||
          (await matchingLine(this.db, live)) !== connectionId
        )
          throw new ConflictException('Hybrid connection changed')
      },
    })
    const messageId = outboundId(key)
    const result = await this.store.sent(tenantId, c, phone, text, options, id, messageId, 'meta')
    // A delivery receipt can beat the HTTP response.
    const statuses = await this.db.metaWhatsappEvent.findMany({
      where: {
        tenantId,
        connectionId,
        eventKey: { in: ['sent', 'delivered', 'read', 'failed'].map((s) => 'status:' + s + ':' + key) },
      },
      select: { eventKey: true },
    })
    if (statuses.length)
      await this.store.save(
        tenantId,
        channelId,
        new Map(),
        [],
        [],
        statuses.map((s) => ({ messageId, status: s.eventKey.split(':')[1] })),
      )
    return result
  }
}
