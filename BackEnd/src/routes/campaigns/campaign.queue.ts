import {current} from '../inbox/channel'
import { ForbiddenException } from '@nestjs/common'
import { Injectable, Logger, OnModuleInit, OnModuleDestroy } from '@nestjs/common'
import { OnEvent } from '@nestjs/event-emitter'
import { ClsService } from 'nestjs-cls'
import { randomInt } from 'node:crypto'
import { PrismaService } from 'src/common/services/prisma.service'
import { InboxRouter } from '../inbox/router'
import { CHAT_MESSAGE_EVENT, ChatEvent } from '../inbox/events'
import { audience } from './audience'
import { persistAudience, reviewAudience } from './campaign-audience'
import { extraFromRows, day, windowOpen, render, optOut } from './rules'

function state(status: string) {
  if (status === 'failed' || status === 'error') return 'error'
  if (status === 'read' || status === 'delivered') return status
  return 'sent'
}
function eligiblePrevious(status: string) {
  return [
    'sending',
    'unknown',
    'sent',
    status,
    ...(status === 'read' ? ['delivered', 'error'] : status === 'delivered' ? ['error'] : []),
  ]
}
@Injectable()
export class CampaignQueue implements OnModuleInit, OnModuleDestroy {
  private timer?: NodeJS.Timeout
  private busy = false
  private lastSweep = 0
  private readonly log = new Logger(CampaignQueue.name)
  constructor(
    private readonly db: PrismaService,
    private readonly cls: ClsService,
    private readonly intake: InboxRouter,
  ) {}
  onModuleInit() {
    this.timer = setInterval(() => void this.tick(), 3000)
    this.timer.unref()
  }
  onModuleDestroy() {
    clearInterval(this.timer)
  }
  @OnEvent(CHAT_MESSAGE_EVENT)
  async notice({ tenantId, channelId, phone, message: m }: ChatEvent) {
    if (!m || !tenantId || !channelId || !phone) return
    await this.cls.run(async () => {
      this.cls.set('tenantId', tenantId)
      const scope = { tenantId, phone, campaign: { tenantId, channelId } }
      if (m.direction === 'inbound') {
        if (m.deleted) return
        if (optOut(m.text ?? ''))
          await this.db.campaignExclusion.createMany({ data: [{ tenantId, phone }], skipDuplicates: true })
        const when = new Date(m.sentAt)
        const recipient = await this.db.campaignRecipient.findFirst({
          where: {
            ...scope,
            attemptedAt: { lte: when, ...(!m.replyToMessageId && { gt: new Date(when.getTime() - day) }) },
            ...(m.replyToMessageId && { messageId: m.replyToMessageId }),
            status: { in: ['sending', 'sent', 'read', 'delivered'] },
          },
          orderBy: { attemptedAt: 'desc' },
        })
        if (recipient)
          await this.db.campaignRecipient.updateMany({
            where: { tenantId, id: recipient.id, repliedAt: null },
            data: { repliedAt: when },
          })
        return
      }
      const status = state(m.status)
      await this.db.campaignRecipient.updateMany({
        where: {
          ...scope,
          OR: [{ id: m.id }, { messageId: m.messageId }],
          attemptedAt: { not: null },
          status: { in: eligiblePrevious(status) },
        },
        data: { status, messageId: m.messageId, reason: status === 'error' ? 'Ошибка отправки' : null },
      })
    })
  }
  // Recover committed Wazzup receipts when the process exited before event delivery.
  private async reconcile() {
    const changed = await this.db.$queryRaw<
      Array<{ tenantId: string; channelId: string; phone: string; id: string; messageId: string; status: string }>
    >`
      SELECT r."tenantId", c."channelId", r.phone, r.id, m."messageId", m.status
      FROM "CampaignRecipient" r
      JOIN "Campaign" c ON c.id=r."campaignId" AND c."tenantId"=r."tenantId"
      JOIN "WazzupMessage" m ON m."tenantId"=r."tenantId" AND m."channelId"=c."channelId"
        AND m.phone=r.phone AND m.direction='outbound' AND (m.id=r.id OR m."messageId"=r."messageId")
      WHERE r."attemptedAt" > (now() AT TIME ZONE 'UTC') - interval '7 days'
      AND (r.status IN ('sending','unknown')
        OR (m.status='read' AND r.status<>'read')
        OR (m.status='delivered' AND r.status IN ('sent','error'))
        OR (m.status IN ('error','failed') AND r.status='sent'))
      LIMIT 100`
    for (const row of changed) {
      const status = state(row.status)
      await this.db.campaignRecipient.updateMany({
        where: {
          tenantId: row.tenantId,
          id: row.id,
          phone: row.phone,
          campaign: { tenantId: row.tenantId, channelId: row.channelId },
          status: { in: eligiblePrevious(status) },
        },
        data: { status, messageId: row.messageId, reason: status === 'error' ? 'Ошибка отправки' : null },
      })
    }
  }
  private async tick() {
    if (this.busy) return
    this.busy = true
    try {
      if (Date.now() - this.lastSweep > 60000) {
        await this.db.campaignRecipient.updateMany({
          where: { status: 'sending', attemptedAt: { lt: new Date(Date.now() - 120000) } },
          data: { status: 'unknown', reason: 'Проверьте доставку в чате' },
        })
        this.lastSweep = Date.now()
        await this.reconcile()
      }
      const due = await this.db.campaign.findMany({
        where: { status: { in: ['running', 'scheduled'] }, nextRunAt: { lte: new Date() } },
        select: { id: true, tenantId: true },
        orderBy: { nextRunAt: 'asc' },
        take: 20,
      })
      for (const { id, tenantId } of due)
        await this.cls.run(async () => {
          this.cls.set('tenantId', tenantId)
          try {
            await this.next(tenantId, id)
          } catch {
            this.log.error('Campaign processing failed')
            await this.db.campaign.updateMany({
              where: { tenantId, id, status: 'running' },
              data: { status: 'paused', reason: 'Проверьте канал и права доступа' },
            })
            await this.db.campaign.updateMany({
              where: { tenantId, id, status: 'scheduled', nextRunAt: { lte: new Date() } },
              data: { nextRunAt: new Date(Date.now() + 30_000) },
            })
          }
        })
    } catch {
      this.log.error('Campaign queue unavailable')
    } finally {
      this.busy = false
    }
  }
  private async next(tenantId: string, id: string) {
    const job = await this.db.$transaction(
      async (tx) => {
        // Serialize competing campaigns before checking the company-wide frequency cap.
        await tx.$queryRaw`SELECT id FROM "Tenant" WHERE id=${tenantId} FOR NO KEY UPDATE`
        await tx.$queryRaw`SELECT id FROM "Campaign" WHERE "tenantId"=${tenantId} AND id=${id} FOR UPDATE`
        const c = await tx.campaign.findFirst({
          where: { tenantId, id, status: { in: ['running', 'scheduled'] }, nextRunAt: { lte: new Date() } },
        })
        if (!c) return
        if (c.status === 'scheduled') {
          if (!c.scheduledAt || c.scheduledAt.getTime() > Date.now()) return
          const saved = await tx.campaignRecipient.findMany({ where: { tenantId, campaignId: id } })
          try {
            const rows = await reviewAudience(tx, c, c.authorId, saved)
            await persistAudience(tx, c, rows)
            const eligible = rows.some((row) => row.reason === null)
            await tx.campaign.update({
              where: { tenantId, id },
              data: {
                status: eligible ? 'running' : 'completed',
                reason: eligible ? null : 'На момент запуска нет доступных получателей',
              },
            })
          } catch (error) {
            if (!(error instanceof ForbiddenException)) throw error
            await tx.campaign.update({
              where: { tenantId, id },
              data: { status: 'draft', scheduledAt: null, reason: 'Запуск отменён: проверьте права автора кампании' },
            })
          }
          return
        }

        const where = { tenantId, campaignId: id }
        const pause = async (reason: string) => {
          await tx.campaign.update({ where: { tenantId, id }, data: { status: 'paused', reason } })
        }
        const defer = async (until: Date) => {
          await tx.campaign.update({ where: { tenantId, id }, data: { nextRunAt: until } })
        }
        if (
          await tx.campaignRecipient.count({
            where: { tenantId, campaign: { tenantId, channelId: c.channelId }, status: 'sending' },
          })
        ) {
          await defer(new Date(Date.now() + 5000))
          return
        }
        const r = await tx.campaignRecipient.findFirst({
          where: { ...where, status: 'queued' },
          orderBy: [{ name: 'asc' }, { phone: 'asc' }],
        })
        if (!r) {
          await tx.campaign.update({ where: { tenantId, id }, data: { status: 'completed' } })
          return
        }
        if (!windowOpen(c)) {
          await tx.campaign.update({ where: { tenantId, id }, data: { nextRunAt: new Date(Date.now() + 60000) } })
          return
        }
        const channel = await current(tx,tenantId)
        if (!channel?.ready || channel.channelId !== c.channelId) {
          await pause('Проверьте подключение WhatsApp')
          return
        }
        const attempts=await tx.campaignRecipient.count({where:{tenantId,attemptedAt:{gt:new Date(Date.now()-day)},campaign:{tenantId,channelId:c.channelId}}})
        if(attempts>=100){await pause('Достигнут лимит 100 отправок за 24 часа');return}
        const last = await tx.campaignRecipient.findFirst({
          where: {
            tenantId,
            attemptedAt: { gt: new Date(Date.now() - day) },
            campaign: { tenantId, channelId: c.channelId },
          },
          orderBy: { attemptedAt: 'desc' },
          select: { attemptedAt: true },
        })
        if (last && last.attemptedAt.getTime() + Math.max(60,c.minSeconds) * 1000 > Date.now()) {
          await defer(new Date(last.attemptedAt.getTime() + Math.max(60,randomInt(c.minSeconds,c.maxSeconds+1)) * 1000))
          return
        }
        const recent = await tx.campaignRecipient.findMany({
          where: { ...where, attemptedAt: { not: null } },
          orderBy: { attemptedAt: 'desc' },
          take: 3,
          select: { status: true },
        })
        if (recent.length === 3 && recent.every((a) => a.status === 'error') && c.reason !== 'retry') {
          await pause('Три ошибки подряд')
          return
        }
        const [now] = await audience(tx, tenantId, c.authorId, c.stageIds, c.text, r.dealId, extraFromRows([r]))
        const text = render(c.text, r.values as Record<string, string>)
        if (
          !now ||
          now.phone !== r.phone ||
          now.contactId !== r.contactId ||
          now.stage !== r.stage ||
          !text ||
          text !== render(c.text, now.values) ||
          now.reason
        ) {
          await tx.campaignRecipient.update({
            where: { tenantId, id: r.id },
            data: { status: 'skipped', reason: now?.reason ?? 'Данные сделки изменились' },
          })
          await defer(new Date())
          return
        }
        await tx.campaignRecipient.update({
          where: { id: r.id, tenantId },
          data: { status: 'sending', attemptedAt: new Date() },
        })
        await tx.campaign.update({
          where: { id, tenantId },
          data: { reason: null, nextRunAt: new Date(Date.now() + 1000 * randomInt(c.minSeconds, c.maxSeconds + 1)) },
        })
        return { r, channel, text, authorId: c.authorId, minSeconds: c.minSeconds, maxSeconds: c.maxSeconds }
      },
      { timeout: 20_000 },
    )
    if (!job) return
    const { r, channel, text, authorId } = job
    try {
      const m = await this.intake.send(tenantId, channel, r.phone, text, { authorId, crmMessageId: r.id })
      const nextRunAt = new Date(Date.now() + 1000 * Math.max(61,randomInt(job.minSeconds, job.maxSeconds + 1)))
      await this.db.campaign.updateMany({
        where: { tenantId, id, status: { in: ['running', 'paused'] }, nextRunAt: { lt: nextRunAt } },
        data: { nextRunAt },
      })
      await this.db.campaignRecipient.updateMany({
        where: { tenantId, id: r.id, status: 'sending' },
        data: { messageId: m.messageId, status: state(m.status) },
      })
    } catch {
      await this.db.campaignRecipient.updateMany({
        where: { tenantId, id: r.id, status: 'sending' },
        data: { status: 'unknown', reason: 'Проверьте доставку в чате' },
      })
      const remaining = await this.db.campaignRecipient.count({ where: { tenantId, campaignId: id, status: 'queued' } })
      await this.db.campaign.updateMany({
        where: { tenantId, id, status: 'running' },
        data: {
          status: remaining ? 'paused' : 'completed',
          reason: 'Не удалось подтвердить отправку. Проверьте WhatsApp.',
        },
      })
    }
  }
}
