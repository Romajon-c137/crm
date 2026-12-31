import { saveChatPhoto } from './avatars'
import { ConflictException, Injectable } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { PrismaService } from 'src/common/services/prisma.service'
import { decrypt, encrypt } from 'src/common/crypto/ai-key-cipher'
import type { Prisma } from '../../../generated/prisma-client/client'
import { api, lineId, normalize } from './astra'
import { Astra } from '../whatsapp-calls/astra'
import { current, selection } from './channel'
import type { HistoryEvent } from './store'

const section = 'inbox:import'
const chunk = (id: string) => section + ':' + id + ':'
const key = (tenantId: string) => ({ tenantId_section: { tenantId, section } })
type Progress = {
  id: string
  channelId: string
  scope: string
  phase: 'listing' | 'reading' | 'saving' | 'done' | 'failed'
  total: number
  scanned: number
  chats: number
  fetched: number
  processed: number
  added: number
  skipped: number
}
type Batch = { phone: string; entries: HistoryEvent[] }
const running = (p?: Progress) => p && p.phase !== 'done' && p.phase !== 'failed'
const chatList = z.array(z.object({ chat: z.string(), phone: z.string().nullish(), lid: z.string().nullish() }))
const jid = /^([1-9]\d{7,14})@s\.whatsapp\.net$/
const digits = /^[1-9]\d{7,14}$/

@Injectable()
export class ChatImport {
  constructor(private db: PrismaService) {}
  private timer?: NodeJS.Timeout

  // A worker lost during a server restart must not lock the dialog indefinitely.
  onModuleInit() {
    this.timer = setInterval(() => void this.expire().catch(() => undefined), 30000)
    this.timer.unref()
  }
  onModuleDestroy() {
    clearInterval(this.timer)
  }

  private async expire() {
    const rows = await this.db.workspaceSetting.findMany({
      where: {
        section,
        updatedAt: { lt: new Date(Date.now() - 120000) },
        OR: ['listing', 'reading', 'saving'].map((phase) => ({ value: { path: ['phase'], equals: phase } })),
      },
    })
    for (const row of rows) {
      const p = row.value as Progress
      if (running(p)) await this.fail(row.tenantId, p.id, row.updatedAt)
    }
  }

  private async fail(tenantId: string, id: string, updatedAt?: Date) {
    await this.db.$transaction(async (tx) => {
      const row = await tx.workspaceSetting.findUnique({ where: key(tenantId) })
      const p = row?.value as Progress
      if (!running(p) || p.id !== id) return
      const changed = await tx.workspaceSetting.updateMany({
        where: { tenantId, section, updatedAt: updatedAt ?? row.updatedAt, value: { equals: p } },
        data: { value: { ...p, phase: 'failed' } },
      })
      if (changed.count)
        await tx.workspaceSetting.deleteMany({ where: { tenantId, section: { startsWith: chunk(id) } } })
    })
  }

  async status(tenantId: string) {
    const row = await this.db.workspaceSetting.findUnique({ where: key(tenantId) })
    return { job: (row?.value as Progress) ?? null }
  }

  async start(tenantId: string, channelId: string, target?: { scope: string; phone: string }) {
    const job: Progress = {
      id: randomUUID(),
      channelId,
      scope: target?.scope ?? 'existing',
      phase: 'listing',
      total: 0,
      scanned: 0,
      chats: 0,
      fetched: 0,
      processed: 0,
      added: 0,
      skipped: 0,
    }
    const existing = await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Tenant" WHERE id=${tenantId} FOR NO KEY UPDATE`
      const row = await tx.workspaceSetting.findUnique({ where: key(tenantId) })
      const p = row?.value as Progress
      if (running(p)) {
        if (p.scope !== job.scope || p.channelId !== channelId) throw new ConflictException('Import already running')
        return p
      }
      const c = await current(tx, tenantId)
      if (!c?.ready || c.provider !== 'astra' || channelId !== c.channelId) throw new ConflictException()
      await tx.workspaceSetting.upsert({
        where: key(tenantId),
        create: { tenantId, section, value: job },
        update: { value: job },
      })
      return null
    })
    if (existing) return { job: existing }
    void this.run(tenantId, job, target?.phone)
      .catch(() => this.fail(tenantId, job.id))
      .catch(() => undefined)
    return { job: { ...job } }
  }

  private async run(tenantId: string, p: Progress, targetPhone?: string) {
    const { channelId, id } = p
    const line = await current(this.db, tenantId)
    const selected = await selection(this.db, tenantId)
    if (!line?.ready || line.channelId !== channelId || selected?.channelId !== channelId) throw new ConflictException()
    const sid = await lineId(this.db, line)
    let pages = 0
    const checkpoint = async (tx: Prisma.TransactionClient = this.db) => {
      const change = await tx.workspaceSetting.updateMany({
        where: {
          tenantId,
          section,
          AND: [{ value: { path: ['id'], equals: id } }, { NOT: { value: { path: ['phase'], equals: 'failed' } } }],
        },
        data: { value: { ...p } },
      })
      if (!change.count) throw new ConflictException()
    }
    const verify = async (tx: Prisma.TransactionClient) => {
      const live = await current(tx, tenantId)
      if (
        !live?.ready ||
        live.channelId !== channelId ||
        live.phone !== line.phone ||
        (await selection(tx, tenantId))?.since !== selected.since ||
        !(await tx.tenant.count({ where: { id: tenantId, status: 'ACTIVE' } }))
      )
        throw new ConflictException()
    }
    const chats = new Map<string, string>()
    const aliases = new Map<string, string>()
    let allowed: Set<string>
    if (targetPhone) {
      allowed = new Set([targetPhone])
      chats.set(targetPhone + '@s.whatsapp.net', targetPhone)
      p.total = 1
    } else {
      const existing = await this.db.$queryRaw<Array<{ phone: string }>>`
      SELECT DISTINCT m.phone FROM "WazzupMessage" m
      JOIN "Contact" c ON c."tenantId"=m."tenantId" AND c."deletedAt" IS NULL
        AND regexp_replace(regexp_replace(c.phone,'[+ .()-]','','g'), '^0?([1-9][0-9]{8})$', '996' || chr(92) || '1')=m.phone
      WHERE m."tenantId"=${tenantId}`
      allowed = new Set(existing.map((row) => row.phone))
    }
    if (allowed.size) {
      let lastChat: string | undefined
      for (let offset = 0; ; offset += 100) {
        await verify(this.db)
        const list = chatList.parse((await (await api(sid, '/chats?limit=100&offset=' + offset)).json()) ?? [])
        if (list.length === 100 && list.at(-1)?.chat === lastChat) throw new Error('Repeated chat page')
        lastChat = list.at(-1)?.chat
        for (const { chat, phone, lid } of list) {
          const number = jid.exec(chat)?.[1] ?? (/^\d+@lid$/.test(chat) ? phone?.replace(/^\+/, '') : null)
          if (number && allowed.has(number) && digits.test(number) && number !== line.phone.replace(/^\+/, '') &&
              (!phone || phone.replace(/^\+/, '') === number)) {
            if (targetPhone && !jid.test(chat)) chats.delete(targetPhone + '@s.whatsapp.net')
            chats.set(chat, number)
            if (lid && /^\d+@lid$/.test(lid)) aliases.set(chat, lid)
          }
        }
        p.total = chats.size
        await checkpoint()
        if (list.length < 100 || (targetPhone && list.some(row => row.chat === targetPhone + '@s.whatsapp.net'))) break
      }
    }
    p.phase = 'reading'
    await checkpoint()
    const included = new Set<string>()
    const photos = new Set<string>()
    const astra = new Astra()
    for (const [chat, phone] of chats) {
      // Refresh even if all messages are already in CRM. Photo privacy or a
      // temporary provider error must not prevent the message import.
      if (!photos.has(phone)) {
        await verify(this.db)
        const avatarUrl = await astra.picture(sid, phone).catch(() => undefined)
        if (avatarUrl !== undefined) await this.db.$transaction(async tx => {
          await tx.$queryRaw`SELECT id FROM "Tenant" WHERE id=${tenantId} FOR NO KEY UPDATE`
          await verify(tx)
          await checkpoint(tx)
          await saveChatPhoto(tx, tenantId, channelId, phone, avatarUrl)
        })
        photos.add(phone)
      }
      let previous: string | undefined
      for (let offset = 0; ; offset += 100) {
        await verify(this.db)
        const path = '/chats/' + encodeURIComponent(chat) + '/messages?raw=true&limit=100&offset=' + offset
        const rows = z.array(z.unknown()).parse((await (await api(sid, path)).json()) ?? [])
        const batch: Batch = { phone, entries: [] }
        for (const row of rows) {
          const source = row as { chat?: string; chatPhone?: string }
          if (!source?.chat || (source.chat !== chat && source.chat !== aliases.get(chat)) || (source.chatPhone && source.chatPhone !== phone)) {
            p.skipped++
            continue
          }
          const item = normalize(row, false, phone)
          if (!item || !Number.isFinite(item.entry.sentAt.getTime())) {
            p.skipped++
            continue
          }
          // Live traffic is owned by the webhook and its lead/notification logic.
          if (item.entry.sentAt.getTime() >= selected.since) continue
          batch.entries.push(item.entry)
        }
        if (rows.length === 100) {
          const last = JSON.stringify(rows.at(-1))
          if (previous === last) throw new Error('Repeated page')
          previous = last
        } else p.scanned++
        if (batch.entries.length) {
          included.add(phone)
          p.chats = included.size
          p.fetched += batch.entries.length
          const part = chunk(id) + pages++
          const value = encrypt(JSON.stringify(batch), tenantId + ':' + part)
          await this.db.$transaction(async (tx) => {
            await checkpoint(tx)
            await tx.workspaceSetting.create({ data: { tenantId, section: part, value } })
          })
        } else await checkpoint()
        if (rows.length < 100) break
      }
    }

    await lineId(this.db, line)
    p.phase = 'saving'
    await checkpoint()
    for (let index = 0; index < pages; index++) {
      const part = chunk(id) + index
      const where = { tenantId_section: { tenantId, section: part } }
      const row = await this.db.workspaceSetting.findUniqueOrThrow({ where })
      const { phone, entries } = JSON.parse(decrypt(String(row.value), tenantId + ':' + part)) as Batch
      await this.db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Tenant" WHERE id=${tenantId} FOR NO KEY UPDATE`
        await verify(tx)
        const known = await tx.wazzupMessage.findMany({
          where: { tenantId, phone, messageId: { in: entries.map((e) => e.messageId) } },
          select: { messageId: true },
        })
        const ids = new Set(known.map((m) => m.messageId))
        const result = await tx.wazzupMessage.createMany({
          data: entries
            .filter((e) => !ids.has(e.messageId))
            .map((e) => ({
              ...e,
              tenantId,
              channelId,
              receivedAt: new Date(0),
              sentAt: new Date(e.sentAt),
            })),
          skipDuplicates: true,
        })
        p.processed += entries.length
        p.added += result.count
        await tx.workspaceSetting.delete({ where })
        await checkpoint(tx)
      })
    }
    p.phase = 'done'
    await this.db.$transaction(async (tx) => {
      await verify(tx)
      await checkpoint(tx)
    })
  }
}
