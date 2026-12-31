import { withChatPhotos } from '../inbox/avatars'
import {current} from '../inbox/channel'
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  NotFoundException,
  Param,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common'
import { createZodDto } from 'nestjs-zod'
import { z } from 'zod'
import { PrismaService } from 'src/common/services/prisma.service'
import { CurrentUser } from 'src/common/decorators/current-user.decorator'
import { Roles } from 'src/common/decorators/roles.decorator'
import { JwtAuthGuard } from 'src/common/guards/jwt-auth.guard'
import { RolesGuard } from 'src/common/guards/roles.guard'
import { TenantStatusGuard } from 'src/common/guards/tenant-status.guard'
import type { AccessTokenPayload as User } from 'src/common/types/jwt.type'
import { audience, metadata } from './audience'
import { extraFromRows, campaignRevision, draftSchema, phoneSchema, previewSchema, render, scheduleTime } from './rules'
import { persistAudience, reviewAudience } from './campaign-audience'
import type { Campaign } from '../../../generated/prisma-client/client'

import {FolderSelection,contactSelection} from './contact-selection'
import {preference} from '../tenants/preferences'
class ActionDto extends createZodDto(
  z.object({
    revision: z.string().length(64).optional(),
    scheduledAt: z.iso.datetime().optional(),
  }),
) {}
class Preview extends createZodDto(previewSchema) {}
class Draft extends createZodDto(draftSchema) {}
class Exclusion extends createZodDto(z.object({ phone: phoneSchema, remove: z.boolean() })) {}
function summary<T extends Campaign>(c: T, rows: { status: string; repliedAt: Date | null; reason: string | null }[]) {
  const count = (...statuses: string[]) => rows.filter((r) => statuses.includes(r.status)).length
  return {
    ...c,
    skipped: count('skipped'),
    blockedReason: rows.length ? Array.from(new Set(rows.map((r) => r.reason).filter(Boolean))).join(' · ') : null,
    total: rows.length - count('skipped'),
    sent: count('sent', 'delivered', 'read'),
    delivered: count('delivered', 'read'),
    read: count('read'),
    replied: rows.filter((r) => r.repliedAt).length,
    errors: count('error', 'unknown'),
  }
}
@Controller('campaigns')
@UseGuards(JwtAuthGuard, TenantStatusGuard, RolesGuard)
@Roles('ADMIN')
export class CampaignController {
  constructor(private readonly db: PrismaService) {}
  @Post('contact-selection')
  async selectContacts(@CurrentUser() {tenantId,userId}:User,@Body() body:FolderSelection){
    await metadata(this.db,tenantId,userId)
    return contactSelection(this.db,tenantId,body)
  }
  @Get('options')
  async options(@CurrentUser() { tenantId, userId }: User) {
    const { fields } = await metadata(this.db, tenantId, userId)
    const channel = await current(this.db,tenantId)
    const stages = await this.db.pipelineStage.findMany({
      where: { tenantId },
      include: { pipeline: true },
      orderBy: [{ pipelineId: 'asc' }, { order: 'asc' }],
    })
    const exclusions = await this.db.campaignExclusion.findMany({ where: { tenantId } })
    return {
      defaults: await preference(this.db,tenantId,'marketing'),
      channel: channel ? { id: channel.channelId, phone: channel.phone } : null,
      stages: stages.map((s) => ({ id: s.id, name: s.name, pipeline: s.pipeline.name })),
      fields,
      exclusions: exclusions.map((x) => x.phone),
    }
  }
  @Post('exclusions')
  async exclude(@CurrentUser() { tenantId, userId }: User, @Body() body: Exclusion) {
    await metadata(this.db, tenantId, userId)
    const data = { tenantId, phone: body.phone }
    if (body.remove) await this.db.campaignExclusion.deleteMany({ where: data })
    else await this.db.campaignExclusion.createMany({ data: [data], skipDuplicates: true })
    return { ok: true }
  }
  @Post('preview')
  async preview(@CurrentUser() u: User, @Body() b: Preview) {
    const rows = await audience(this.db, u.tenantId, u.userId, b.stageIds, b.text, undefined, b.extra)
    return withChatPhotos(this.db, await current(this.db, u.tenantId), rows)
  }
  @Get()
  async list(@CurrentUser() { tenantId, userId }: User) {
    await metadata(this.db, tenantId, userId)
    const rows = await this.db.campaign.findMany({
      where: { tenantId },
      orderBy: { createdAt: 'desc' },
      include: { recipients: { select: { status: true, repliedAt: true, reason: true } } },
    })
    const result: ReturnType<typeof summary>[] = []
    for (const { recipients, ...c } of rows) {
      if (!['draft', 'scheduled'].includes(c.status) || !recipients.length) {
        result.push(summary(c, recipients))
        continue
      }
      const saved = await this.db.campaignRecipient.findMany({ where: { tenantId, campaignId: c.id } })
      result.push(summary(c, await reviewAudience(this.db, c, userId, saved)))
    }
    return result
  }
  @Get(':id')
  async detail(@CurrentUser() { tenantId, userId }: User, @Param('id') id: string) {
    await metadata(this.db, tenantId, userId)
    const c = await this.db.campaign.findFirst({
      where: { tenantId, id },
      include: { recipients: { where: { tenantId }, orderBy: [{ name: 'asc' }, { phone: 'asc' }] } },
    })
    if (!c) throw new NotFoundException()
    if (['draft', 'scheduled'].includes(c.status)) c.recipients = await reviewAudience(this.db, c, userId, c.recipients)
    return {
      ...summary(c, c.recipients),
      recipients: await withChatPhotos(this.db, await current(this.db, tenantId), c.recipients),
      extra: extraFromRows(c.recipients),
      revision: campaignRevision(c, c.recipients),
    }
  }
  @Post()
  create(@CurrentUser() u: User, @Body() b: Draft) {
    return this.save(u, b)
  }
  @Put(':id')
  edit(@CurrentUser() u: User, @Body() b: Draft, @Param('id') id: string) {
    return this.save(u, b, id)
  }
  private async save({ tenantId, userId }: User, b: Draft, id?: string) {
    const { phones, extra, ...rest } = b
    const rows = await audience(this.db, tenantId, userId, b.stageIds, b.text, undefined, extra)
    const expected = new Set(phones)
    if (expected.size !== rows.length || rows.some((r) => !expected.has(r.phone)))
      throw new ConflictException('Список изменился. Обновите получателей.')
    const excluded = new Set(b.excludedPhones)
    const data = { ...rest, tenantId, authorId: userId, scheduledAt: null }
    return this.db.$transaction(
      async (tx) => {
        if (id) {
          const updated = await tx.campaign.updateMany({ where: { tenantId, id, status: 'draft' }, data })
          if (!updated.count) throw new ConflictException()
          await tx.campaignRecipient.deleteMany({ where: { tenantId, campaignId: id } })
        }
        const c = id
          ? await tx.campaign.findFirstOrThrow({ where: { tenantId, id } })
          : await tx.campaign.create({ data })
        const recipients = rows.map((r) => ({
          ...r,
          tenantId,
          campaignId: c.id,
          repliedAt: null,
          ...(excluded.has(r.phone) ? { status: 'skipped', reason: 'Исключён вручную' } : {}),
        }))
        if (recipients.length) await tx.campaignRecipient.createMany({ data: recipients })
        return summary(c, recipients)
      },
      { timeout: 20000 },
    )
  }
  @Post(':id/:action')
  async action(
    @CurrentUser() { tenantId, userId }: User,
    @Param('id') id: string,
    @Param('action') action: string,
    @Body() body: ActionDto,
  ) {
    await metadata(this.db, tenantId, userId)
    const running = action === 'start' || action === 'resume'
    const from =
      action === 'start'
        ? ['draft', 'scheduled']
        : action === 'schedule'
          ? ['draft', 'scheduled']
          : action === 'unschedule'
            ? ['scheduled']
            : action === 'resume'
              ? ['paused']
              : action === 'pause'
                ? ['running']
                : action === 'stop'
                  ? ['running', 'paused']
                  : []
    if (!from.length) throw new NotFoundException()
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Campaign" WHERE "tenantId"=${tenantId} AND id=${id} FOR UPDATE`
      const c = await tx.campaign.findFirst({ where: { id, tenantId, status: { in: from } } })
      if (!c) throw new ConflictException()
      if (action === 'start' || action === 'schedule' || action === 'unschedule') {
        const saved = await tx.campaignRecipient.findMany({ where: { tenantId, campaignId: id } })
        const rows = c.status === 'draft' || action === 'start' ? await reviewAudience(tx, c, userId, saved) : saved
        if (body.revision !== campaignRevision(c, rows))
          throw new ConflictException('Кампания изменилась. Обновите карточку и повторите.')
        if (action === 'unschedule') {
          await tx.campaign.update({
            where: { id, tenantId },
            data: { status: 'draft', scheduledAt: null, reason: null },
          })
          return { ok: true }
        }
        if (action === 'schedule') {
          const scheduledAt = scheduleTime(body.scheduledAt)
          if (!scheduledAt) throw new BadRequestException('Укажите дату и время в будущем')
          const channel = await current(tx,tenantId)
          const excluded = new Set(c.excludedPhones)
          const hasAudience = saved.some(
            (row) => !excluded.has(row.phone) && render(c.text, row.values as Record<string, string>),
          )
          if (!channel?.ready || channel.channelId !== c.channelId || !hasAudience)
            throw new BadRequestException('Проверьте канал, текст и список получателей')
          await tx.campaign.update({
            where: { id, tenantId },
            data: {
              status: 'scheduled',
              scheduledAt,
              nextRunAt: scheduledAt,
              authorId: userId,
              reason: null,
              startHour: 0,
              endHour: 24,
              days: [1, 2, 3, 4, 5, 6, 7],
            },
          })
          return { ok: true }
        }
        if (!rows.some((row) => row.reason === null)) throw new BadRequestException('Нет доступных получателей')
        await persistAudience(tx, c, rows)
      }
      if (running) {
        const channel = await current(tx,tenantId)
        if (
          !channel ||
          channel.channelId !== c.channelId ||
          !c.text.trim() ||
          !(await tx.campaignRecipient.count({ where: { tenantId, campaignId: id, status: 'queued' } }))
        )
          throw new BadRequestException('Проверьте канал и список получателей')
      }
      await tx.campaign.update({
        where: { id, tenantId },
        data: {
          status: running ? 'running' : action === 'pause' ? 'paused' : 'stopped',
          reason: action === 'resume' ? 'retry' : null,
          ...(running
            ? {
                ...(action === 'start'
                  ? { authorId: userId, scheduledAt: null, startHour: 0, endHour: 24, days: [1, 2, 3, 4, 5, 6, 7] }
                  : { authorId: userId }),
                nextRunAt: new Date(Math.max(Date.now(), action === 'resume' ? c.nextRunAt.getTime() : 0)),
              }
            : {}),
        },
      })
      if (action === 'stop')
        await tx.campaignRecipient.updateMany({
          where: { tenantId, campaignId: id, status: 'queued' },
          data: { status: 'skipped', reason: 'Рассылка остановлена' },
        })
      return { ok: true }
    })
  }
}
