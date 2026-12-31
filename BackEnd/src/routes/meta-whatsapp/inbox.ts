import { BadGatewayException, BadRequestException, Injectable, NotFoundException, StreamableFile } from '@nestjs/common'
import { z } from 'zod'
import { PrismaService } from 'src/common/services/prisma.service'
import { decrypt, encrypt } from 'src/common/crypto/ai-key-cipher'
import { prepareMedia, maxMediaBytes } from '../wazzup/wazzup-media'
import { current } from '../inbox/channel'
import { conversationKey } from '../inbox/delta'
import { day, indexInbound, outboundId } from './message-index'
import { graph } from './meta.service'

const mediaTypes = ['image', 'video', 'document', 'audio']
const mimeTypes = [
  'image/jpeg',
  'image/png',
  'video/mp4',
  'application/pdf',
  'audio/mpeg',
  'audio/mp4',
  'audio/ogg',
  'audio/aac',
]
const levels = ['accepted', 'sent', 'failed', 'delivered', 'read']
const message = z
  .object({
    from: z.string().optional(),
    to: z.string().optional(),
    timestamp: z.string().regex(/^\d{10}$/),
    contactName: z.string().optional(),
    type: z.string(),
    text: z.object({ body: z.string() }).optional(),
  })
  .passthrough()
const attachment = z.object({
  id: z.string().regex(/^\d+$/),
  caption: z.string().optional(),
  filename: z.string().optional(),
})
type Row = { id: string; connectionId: string; eventKey: string; body: unknown }
type EventRow = Omit<Row, 'body'> & { tenantId: string; encryptedPayload: string }
function unpack(row: EventRow): Row {
  return {
    ...row,
    body: JSON.parse(decrypt(row.encryptedPayload, 'meta-event:' + row.tenantId + ':' + row.connectionId)),
  }
}
function parse(row: Row) {
  const outgoing = row.eventKey.startsWith('out:')
  if (!outgoing && !row.eventKey.startsWith('message:')) return
  const parsed = message.safeParse(row.body)
  if (!parsed.success) return
  const m = parsed.data
  const peer = outgoing ? m.to : m.from
  if (!peer || !/^\d{5,16}$/.test(peer)) return
  const file = mediaTypes.includes(m.type) ? attachment.safeParse(m[m.type]).data : undefined
  return {
    id: row.id,
    connectionId: row.connectionId,
    peer,
    name: m.contactName,
    outgoing,
    at: Number(m.timestamp) * 1000,
    text: m.text?.body ?? file?.caption ?? '',
    kind: file ? m.type : m.type === 'text' ? 'text' : 'unknown',
    filename: file?.filename,
    mediaId: file?.id,
  }
}
export function buildFeed(rows: Row[]) {
  const statuses = new Map<string, number>()
  for (const row of rows) {
    const match = /^status:(sent|failed|delivered|read):(.+)$/.exec(row.eventKey)
    if (match) {
      const key = row.connectionId + ':' + match[2]
      statuses.set(key, Math.max(statuses.get(key) ?? 0, levels.indexOf(match[1])))
    }
  }
  return rows
    .flatMap((row) => {
      const m = parse(row)
      if (!m) return []
      const status = m.outgoing ? levels[statuses.get(row.connectionId + ':' + row.eventKey.slice(4)) ?? 0] : undefined
      return [{ ...m, mediaId: undefined, status }]
    })
    .sort((a, b) => a.at - b.at)
}
export function canReply(m: ReturnType<typeof parse>, now: number) {
  return !!m && !m.outgoing && now >= m.at && now - m.at < day
}
@Injectable()
export class MetaInbox {
  constructor(private db: PrismaService) {}
  async list(tenantId: string) {
    const hybrid = (await current(this.db, tenantId))?.hybrid
    const rows = await this.db.metaWhatsappEvent.findMany({
      where: { tenantId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 501,
      include: { connection: { select: { displayPhone: true } } },
    })
    const lines = new Map(rows.map((r) => [r.connectionId, r.connection.displayPhone]))
    return {
      limited: rows.length > 500,
      messages: buildFeed(rows.slice(0, 500).reverse().map(unpack)).map((m) => ({
        ...m,
        ...(m.connectionId === hybrid && { hybrid: true }),
        line: lines.get(m.connectionId),
      })),
    }
  }
  // Older webhooks predate the index. Only the last day can open a window.
  async indexRecent(tenantId: string, connectionId: string) {
    let cursor: string | undefined
    for (;;) {
      const rows = await this.db.metaWhatsappEvent.findMany({
        where: {
          tenantId,
          connectionId,
          eventKey: { startsWith: 'message:' },
          peerKey: null,
          createdAt: { gte: new Date(Date.now() - day) },
          ...(cursor && { id: { gt: cursor } }),
        },
        orderBy: { id: 'asc' },
        take: 100,
      })
      for (const row of rows) {
        const data = indexInbound(tenantId, connectionId, unpack(row).body as Record<string, unknown>)
        if (data.peerKey)
          await this.db.metaWhatsappEvent.updateMany({ where: { tenantId, connectionId, id: row.id }, data })
      }
      if (rows.length < 100) break
      cursor = rows[rows.length - 1].id
    }
  }
  private async resolve(tenantId: string, id: string) {
    const row = await this.db.metaWhatsappEvent.findFirst({ where: { tenantId, id }, include: { connection: true } })
    if (!row || row.connection.tenantId !== tenantId) throw new NotFoundException()
    const m = parse(unpack(row))
    if (!m) throw new NotFoundException()
    const { encryptedToken, phoneNumberId } = row.connection
    return { m, phoneNumberId, token: decrypt(encryptedToken, 'meta:' + tenantId + ':' + phoneNumberId) }
  }
  async reply(tenantId: string, id: string, input: unknown, file?: Express.Multer.File) {
    await this.send(tenantId, id, input, file)
    return { accepted: true }
  }
  async send(
    tenantId: string,
    id: string,
    input: unknown,
    file?: Pick<Express.Multer.File, 'buffer' | 'mimetype' | 'originalname'>,
    route?: { connectionId: string; channelId: string; phone: string; quote?: string; validate: () => Promise<void> },
  ) {
    const { m, token, phoneNumberId } = await this.resolve(tenantId, id)
    if (route && (route.connectionId !== m.connectionId || route.phone !== m.peer)) throw new BadRequestException()
    if (!route && (await current(this.db, tenantId))?.hybrid === m.connectionId)
      throw new BadRequestException('Use primary chat')
    const content = z
      .object({
        text: z
          .string()
          .trim()
          .max(file ? 1024 : 4096)
          .default(''),
        voice: z.enum(['true', 'false']).optional(),
      })
      .strict()
      .safeParse(input)
    if (!content.success || !canReply(m, Date.now())) throw new BadRequestException()
    const { text, voice } = content.data
    if (!file && !text) throw new BadRequestException()
    let type = 'text'
    let payload: Record<string, unknown> = { body: text }
    if (file) {
      const media = await prepareMedia(file, voice === 'true')
      type = media.type === 'voice' ? 'audio' : media.type
      if (
        !mimeTypes.includes(media.mimetype) ||
        (type === 'audio' && text) ||
        (type === 'image' && media.buffer.length > 5242880)
      )
        throw new BadRequestException()
      const form = new FormData()
      form.append('messaging_product', 'whatsapp')
      form.append('type', media.mimetype)
      form.append('file', new Blob([new Uint8Array(media.buffer)], { type: media.mimetype }), media.name)
      const result = await graph(phoneNumberId + '/media', z.object({ id: z.string().regex(/^\d+$/) }), token, form)
      payload = {
        id: result.id,
        ...(text ? { caption: text } : {}),
        ...(type === 'document' ? { filename: media.name } : {}),
        ...(voice === 'true' ? { voice: true } : {}),
      }
    }
    await route?.validate()
    if (!canReply(m, Date.now())) throw new BadRequestException()
    const body = {
      ...(route?.quote && { context: { message_id: route.quote } }),
      messaging_product: 'whatsapp',
      to: m.peer,
      type,
      [type]: payload,
    }
    const sent = await graph(
      phoneNumberId + '/messages',
      z.object({ messages: z.array(z.object({ id: z.string().min(1) })).min(1) }),
      token,
      JSON.stringify(body),
    )
    const key = sent.messages[0].id
    const recorded = await this.db.metaWhatsappEvent.createMany({
      skipDuplicates: true,
      data: [
        {
          tenantId,
          connectionId: m.connectionId,
          eventKey: 'out:' + key,
          stanzaId: outboundId(key),
          inboxChannel: route?.channelId,
          peerKey: conversationKey(tenantId, m.connectionId, m.peer),
          encryptedPayload: encrypt(
            JSON.stringify({ ...body, id: key, timestamp: String(Math.floor(Date.now() / 1000)) }),
            'meta-event:' + tenantId + ':' + m.connectionId,
          ),
        },
      ],
    })
    if (route && !recorded.count) {
      // An echo may have inserted the outbound event before Graph replied.
      await this.db.metaWhatsappEvent.updateMany({
        where: { tenantId, connectionId: m.connectionId, eventKey: 'out:' + key },
        data: {
          inboxChannel: route.channelId,
          stanzaId: outboundId(key),
          peerKey: conversationKey(tenantId, m.connectionId, m.peer),
        },
      })
    }
    return key
  }
  async media(tenantId: string, id: string) {
    const { m, token, phoneNumberId } = await this.resolve(tenantId, id)
    if (!m.mediaId) throw new NotFoundException()
    const info = await graph(
      m.mediaId + '?phone_number_id=' + phoneNumberId,
      z.object({ url: z.string().url(), mime_type: z.string(), file_size: z.coerce.number().max(maxMediaBytes) }),
      token,
    )
    const url = new URL(info.url)
    const type = info.mime_type.split(';')[0]
    if (
      url.origin !== 'https://lookaside.fbsbx.com' ||
      !mimeTypes.includes(type) ||
      type.split('/')[0] !== (m.kind === 'document' ? 'application' : m.kind)
    )
      throw new BadGatewayException()
    try {
      const response = await fetch(url, {
        redirect: 'error',
        signal: AbortSignal.timeout(15000),
        headers: { Authorization: 'Bearer ' + token },
      })
      if (!response.ok || !response.body) throw new Error()
      const reader = response.body.getReader()
      const parts: Uint8Array[] = []
      let size = 0
      for (;;) {
        const part = await reader.read()
        if (part.done) break
        size += part.value.length
        if (size > maxMediaBytes) {
          await reader.cancel()
          throw new Error()
        }
        parts.push(part.value)
      }
      return new StreamableFile(Buffer.concat(parts), { type, disposition: 'attachment' })
    } catch {
      throw new BadGatewayException()
    }
  }
}
