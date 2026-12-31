import { saveChatPhoto } from './avatars'
import { BadGatewayException, ConflictException, Injectable, UnauthorizedException } from '@nestjs/common'
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import { PrismaService } from 'src/common/services/prisma.service'
import env from 'src/common/config'
import { Astra } from '../whatsapp-calls/astra'
import { isSystemEcho } from '../auth/phone-utils'
import { maxMediaBytes } from '../inbox/media'
import { Channel, Delivery, Transport, selection, section } from './channel'
import { InboxStore, HistoryEvent } from './store'

const token = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/)
const address = z.string().regex(/^[1-9]\d{7,14}$/)
const message = z.object({
  id: token,
  chat: z.string(),
  chatPhone: address.optional(),
  fromMe: z.boolean(),
  timestamp: z.number().int().positive(),
  isGroup: z.boolean().optional(),
  editedId: token.optional(),
  quotedMessageId: token.optional(),
  type: z.string().optional(),
  body: z.string().optional(),
  text: z.string().optional(),
  pushName: z.string().optional(),
  viewOnce: z.boolean().optional(),
  raw: z.record(z.string(), z.unknown()).nullish(),
})
export function normalize(data: unknown, deleted = false, canonical?: string) {
  const parsed = message.safeParse(data)
  if (!parsed.success) return
  const m = parsed.data
  if (m.isGroup || !/@(s\.whatsapp\.net|lid)$/.test(m.chat)) return
  const phone = address.safeParse(canonical ?? m.chatPhone ?? m.chat.replace(/@s\.whatsapp\.net$/, '')).data
  if (!phone) return
  const once = m.viewOnce || m.raw?.viewOnceMessage || m.raw?.viewOnceMessageV2
  const text = once ? null : (m.text ?? m.body)?.slice(0, 4096) || null
  if (m.fromMe && isSystemEcho(text)) return
  const raw = z
    .object({
      PTT: z.boolean().optional(),
      ptt: z.boolean().optional(),
      fileName: z.string().optional(),
      contextInfo: z.object({ stanzaID: token.optional() }).optional(),
    })
    .safeParse(m.raw?.[m.type + 'Message']).data
  const type = once
    ? 'view_once'
    : m.type === 'audio' && (raw?.PTT || raw?.ptt)
      ? 'voice'
      : m.type === 'sticker'
        ? 'image'
        : (m.type ?? 'text')
  const entry: HistoryEvent = {
    messageId: m.editedId ?? m.id,
    phone,
    direction: m.fromMe ? 'outbound' : 'inbound',
    type,
    text,
    mediaUrl: null,
    mediaName: raw?.fileName?.slice(0, 150),
    replyToMessageId: m.quotedMessageId ?? raw?.contextInfo?.stanzaID,
    status: m.fromMe ? 'sent' : null,
    sentAt: new Date(m.timestamp),
    edited: !!m.editedId,
    deleted,
  }
  return { entry, name: m.pushName?.trim().slice(0, 100) }
}
function secret(sid: string) {
  return createHmac('sha256', Buffer.from(env.AI_KEY_ENCRYPTION_SECRET, 'base64'))
    .update('inbox:' + sid)
    .digest('hex')
}
export function verify(sid: string, buf: Buffer, signature: string) {
  const expected = 'sha256=' + createHmac('sha256', secret(sid)).update(buf).digest('hex')
  if (!/^sha256=[a-f0-9]{64}$/.test(signature) || !timingSafeEqual(Buffer.from(expected), Buffer.from(signature)))
    throw new UnauthorizedException()
}
export async function api(sid: string, path: string, method = 'GET', body?: unknown, timeout = 15000) {
  const key = process.env.WACALLS_API_KEY
  if (!key) throw new ConflictException('AstraCalls unavailable')
  const r = await fetch('http://127.0.0.1:18080/api/sessions/' + token.parse(sid) + path, {
    method,
    headers: { 'X-API-Key': key, 'X-Client-Id': 'deer', 'Content-Type': 'application/json' },
    redirect: 'error',
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeout),
  })
  if (!r.ok) {
    await r.body?.cancel()
    throw new BadGatewayException('AstraCalls unavailable')
  }
  return r
}
export async function lineId(db: PrismaService, c: Channel) {
  const l = await db.waLine.findUnique({ where: { tenantId: c.tenantId } })
  if (!l || l.state !== 'ready' || 'astra:' + l.generation !== c.channelId || l.phone !== c.phone)
    throw new ConflictException('Reconnect WhatsApp')
  const live = await new Astra().line(l.sid)
  if (!live || live.duplicate || live.number !== l.phone) throw new ConflictException('Verify WhatsApp number')
  return l.sid
}
async function sendRaw(
  sid: string,
  requestId: string,
  phone: string,
  text: string,
  options: Delivery['options'],
  bytes?: Buffer,
) {
  const m = options.media
  const kind = z
    .enum(['text', 'audio', 'image', 'video', 'document'])
    .parse(m?.type === 'voice' ? 'audio' : (m?.type ?? 'text'))
  if (m && !bytes) throw new ConflictException('Attachment unavailable')
  const result = await api(sid, '/messages/' + kind + '?id=' + encodeURIComponent(requestId), 'POST', {
    to: address.parse(phone),
    quotedMessageId: options.replyToMessageId,
    ...(m
      ? { base64: bytes!.toString('base64'), fileName: m.name, mimetype: m.mimetype, ptt: m.type === 'voice' }
      : { text }),
  })
  return z.object({ id: token }).parse(await result.json()).id
}
export async function sendSystem(db: PrismaService, c: Channel, phone: string, text: string) {
  await sendRaw(await lineId(db, c), randomUUID(), phone, text, {})
}
@Injectable()
export class AstraTransport implements Transport {
  readonly localMedia = true
  constructor(
    private db: PrismaService,
    private store: InboxStore,
  ) {}
  async lookup(c: Channel, phone: string, preview = false) {
    const number = address.parse(phone)
    const sid = await lineId(this.db, c)
    const response = await api(sid, '/contacts/check?phone=' + number)
    const exists = z.object({ exists: z.boolean() }).parse(await response.json()).exists
    const avatarUrl = exists && preview ? await new Astra().picture(sid, number).catch(() => null) : null
    return { exists, avatarUrl }
  }
  async send({ channel: c, phone, text, options, id }: Delivery) {
    const sid = await lineId(this.db, c)
    const asset = options.media?.assetId
      ? await this.db.wazzupAsset.findFirstOrThrow({ where: { id: options.media.assetId, tenantId: c.tenantId } })
      : null
    const mid = await sendRaw(sid, id, phone, text, options, asset ? Buffer.from(asset.data) : undefined)
    return this.store.sent(c.tenantId, c, phone, text, options, id, mid, c.hybrid ? 'astra' : undefined)
  }
  system = (c: Channel, phone: string, text: string) => sendSystem(this.db, c, phone, text)
  async change(c: Channel, phone: string, messageId: string, text?: string) {
    const r = await api(await lineId(this.db, c), text ? '/messages/edit' : '/messages', text ? 'PUT' : 'DELETE', {
      to: phone,
      messageId,
      text,
      fromMe: true,
    })
    await r.body?.cancel()
    return this.store.changed(c.tenantId, c, messageId, text)
  }
  async read(c: Channel, phone: string, messageId: string) {
    const r = await api(await lineId(this.db, c), '/messages/seen', 'POST', { to: phone, messageId })
    await r.body?.cancel()
  }
  async subscribe(c: Channel) {
    const sid = await lineId(this.db, c)
    const url = 'http://127.0.0.1:' + env.PORT + '/inbox/astra/events'
    const list = z
      .object({ webhooks: z.array(z.object({ id: token, url: z.string() })) })
      .parse(await (await api(sid, '/webhooks')).json())
    const old = list.webhooks.find((x) => x.url === url)
    const r = await api(sid, old ? '/webhooks/' + old.id : '/webhooks', old ? 'PUT' : 'POST', {
      name: 'Deer CRM',
      url,
      secret: secret(sid),
      events: ['message', 'receipt', 'deleted'],
      ignoreGroups: true,
      ignoreFromMe: false,
      signatureFormat: 'default',
    })
    await r.body?.cancel()
  }
  async receive(raw: Buffer, signature: string, body: unknown) {
    const e = z.object({ session: token, event: z.string(), timestamp: z.number(), data: z.unknown() }).parse(body)
    verify(e.session, raw, signature)
    const line = await this.db.waLine.findUnique({ where: { sid: e.session } })
    if (!line) return
    const { tenantId } = line
    const s = await selection(this.db, tenantId)
    if (
      !s ||
      s.channelId !== 'astra:' + line.generation ||
      e.timestamp < s.since ||
      !(await this.db.tenant.count({ where: { id: tenantId, status: 'ACTIVE' } }))
    )
      return
    if (e.event === 'receipt') {
      const { type, ids } = z.object({ type: z.string(), ids: z.array(token).max(1000) }).parse(e.data)
      const status = ['read', 'played'].includes(type)
        ? 'read'
        : type === '' || type === 'delivered'
          ? 'delivered'
          : null
      if (status) {
        const present = await this.db.wazzupMessage.findMany({
          where: { tenantId, channelId: s.channelId, messageId: { in: ids }, direction: 'outbound' },
          select: { messageId: true },
        })
        await this.store.save(
          tenantId,
          s.channelId,
          new Map(),
          [],
          [],
          ids.map((messageId) => ({ messageId, status })),
        )
        // Retry receipts racing the send response. Ignore receipts predating activation.
        if (present.length < new Set(ids).size && Date.now() - e.timestamp < 15000)
          throw new BadGatewayException('Receipt pending')
      }
    } else if (['message', 'deleted'].includes(e.event)) {
      await this.ingest(tenantId, s.channelId, line.sid, s.since, e.data, e.event === 'deleted')
    }
  }
  private async ingest(
    tenantId: string,
    channelId: string,
    sid: string,
    since: number,
    data: unknown,
    deleted = false,
    canonical?: string,
  ) {
    const item = normalize(data, deleted, canonical)
    if (!item || item.entry.sentAt.getTime() < since || item.entry.sentAt.getTime() > Date.now() + 60000) return
    const { entry: m, name } = item
    const { phone, messageId, sentAt, text, edited } = m
    const known = await this.db.wazzupMessage.findUnique({
      where: { tenantId_channelId_messageId: { tenantId, channelId, messageId } },
    })
    if (
      known &&
      (known.phone !== phone ||
        known.deleted ||
        (!deleted && !edited && (known.assetId || !['image', 'document', 'audio', 'video', 'voice'].includes(m.type))))
    )
      return
    if (!deleted && !known?.assetId && ['image', 'document', 'audio', 'video', 'voice'].includes(m.type)) {
      try {
        await this.download(tenantId, sid, m)
      } catch {
        m.text ??= 'Вложение недоступно'
      }
    }
    const dialogs = new Map()
    if (!known && !deleted && !edited && m.direction === 'inbound')
      dialogs.set(phone, { messageId, receivedAt: sentAt.getTime(), contactName: name || undefined })
    await this.store.save(tenantId, channelId, dialogs, [{ phone, messageId, sentAt, text, edited, deleted }], [m], [])
    const page = this.avatarPages.get(channelId)
    if (dialogs.size && page && !page.after && page.next > Date.now()) {
      const dialog = await this.db.wazzupInboundDialog.findUnique({
        where: { tenantId_channelId_phone: { tenantId, channelId, phone } },
        select: { avatarUrl: true },
      })
      if (dialog && !dialog.avatarUrl) page.next = Math.min(page.next, Date.now() + 60000)
    }
  }
  private async download(tenantId: string, sid: string, m: HistoryEvent) {
    const r = await api(sid, '/messages/' + token.parse(m.messageId) + '/media')
    const mime = r.headers.get('content-type')?.split(';')[0].trim() ?? ''
    if (
      !/^(image\/(jpeg|png|webp|gif)|audio\/(ogg|mpeg|mp4|aac)|video\/(mp4|webm)|application\/pdf)$/.test(mime) ||
      !r.body
    ) {
      await r.body?.cancel()
      throw new Error()
    }
    const chunks: Buffer[] = []
    let size = 0
    const reader = r.body.getReader()
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > maxMediaBytes) {
        await reader.cancel()
        throw new Error()
      }
      chunks.push(Buffer.from(value))
    }
    const asset = await this.db.wazzupAsset.create({
      data: { tenantId, mime, data: new Uint8Array(Buffer.concat(chunks)) },
      select: { id: true },
    })
    Object.assign(m, {
      assetId: asset.id,
      mediaMime: mime,
      mediaBytes: size,
      mediaName: m.mediaName || 'file.' + mime.split('/')[1],
      mediaUrl: 'asset:' + asset.id,
    })
  }
  // Rotate through existing dialogs independently of the message cursor.
  // A private picture returns an empty URL. Keep prior data on provider errors.
  private readonly avatarPages = new Map<string, { after?: string; next: number }>()
  private async refreshAvatars(tenantId: string, channelId: string, sid: string) {
    const page = this.avatarPages.get(channelId)
    if (page && page.next > Date.now()) return
    // Outbound-only contacts need a photo even before the first inbound chat.
    const dialogs = await this.db.$queryRaw<Array<{ phone: string; avatarUrl: string | null }>>`
      WITH numbers AS (
        SELECT regexp_replace(regexp_replace(phone, '[+[:space:]().-]', '', 'g'),
          '^0?([1-9][0-9]{8})$', '996' || chr(92) || '1') AS phone
        FROM "Contact" WHERE "tenantId"=${tenantId} AND "deletedAt" IS NULL
        UNION
        SELECT phone FROM "WazzupInboundDialog" WHERE "tenantId"=${tenantId} AND "channelId"=${channelId}
      )
      SELECT n.phone, d."avatarUrl" FROM numbers n
      LEFT JOIN "WazzupInboundDialog" d ON d."tenantId"=${tenantId} AND d."channelId"=${channelId} AND d.phone=n.phone
      WHERE n.phone ~ '^[1-9][0-9]{7,14}$' AND n.phone > ${page?.after ?? ''}
      ORDER BY n.phone LIMIT 10`
    const astra = new Astra()
    for (const { phone, avatarUrl } of dialogs) {
      try {
        const url = await astra.picture(sid, phone)
        if (url !== avatarUrl) await saveChatPhoto(this.db, tenantId, channelId, phone, url)
      } catch {
        // One unavailable profile must not stall the rest of the page.
        continue
      }
    }
    this.avatarPages.set(channelId, dialogs.length === 10
      ? { after: dialogs.at(-1)!.phone, next: 0 }
      : { next: Date.now() + 60 * 60000 })
  }
  private timer?: NodeJS.Timeout
  private running = false
  onModuleInit() {
    if (!process.env.WACALLS_API_KEY) return
    this.timer = setInterval(() => void this.scan(), 60000)
    this.timer.unref()
  }
  onModuleDestroy() {
    clearInterval(this.timer)
  }
  private async scan() {
    if (this.running) return
    this.running = true
    try {
      const lines = await this.db.waLine.findMany({ where: { state: 'ready' } })
      for (const line of lines)
        await this.reconcile(line.tenantId, line.sid, line.generation).catch(() =>
          console.warn('Inbox reconciliation delayed'),
        )
    } catch {
      console.warn('Inbox sync unavailable')
    } finally {
      this.running = false
    }
  }
  async reconcile(tenantId: string, sid: string, generation: string) {
    const s = await selection(this.db, tenantId)
    if (
      !s ||
      s.channelId !== 'astra:' + generation ||
      !(await this.db.tenant.count({ where: { id: tenantId, status: 'ACTIVE' } }))
    )
      return
    const until = Date.now()
    await Promise.all([
      this.refreshAvatars(tenantId, s.channelId, sid).catch(() => console.warn('Avatar refresh delayed')),
      this.syncMessages(tenantId, sid, s, until),
    ])
  }
  private async syncMessages(tenantId: string, sid: string, s: NonNullable<Awaited<ReturnType<typeof selection>>>, until: number) {
    const floor = Math.max(s.since, s.cursor - 120000)
    for (let offset = 0; offset < 5000; offset += 100) {
      const chats =
        z
          .array(z.object({ chat: z.string(), timestamp: z.number(), phone: z.string().optional() }))
          .nullish()
          .parse(await (await api(sid, '/chats?limit=100&offset=' + offset)).json()) ?? []
      for (const chat of chats) {
        if (chat.timestamp < floor || !chat.chat.endsWith('@s.whatsapp.net')) continue
        const phone = address.safeParse(chat.chat.split('@')[0]).data
        if (!phone) continue
        for (let page = 0; ; page += 100) {
          const rows =
            z
              .array(z.unknown())
              .nullish()
              .parse(
                await (
                  await api(
                    sid,
                    '/chats/' + encodeURIComponent(chat.chat) + '/messages?raw=true&limit=100&offset=' + page,
                  )
                ).json(),
              ) ?? []
          for (const row of rows.slice().reverse())
            await this.ingest(tenantId, s.channelId, sid, floor, row, false, phone)
          if (rows.length < 100 || (message.safeParse(rows.at(-1)).data?.timestamp ?? 0) < floor) break
        }
      }
      if (chats.length < 100 || chats.at(-1)!.timestamp < floor) break
    }
    await this.db.workspaceSetting.updateMany({
      where: { tenantId, section, value: { equals: s } },
      data: { value: { ...s, cursor: until } },
    })
  }
}
