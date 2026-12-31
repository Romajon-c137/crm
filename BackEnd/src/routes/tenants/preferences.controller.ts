import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Header,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common'
import { createZodDto } from 'nestjs-zod'
import { z } from 'zod'
import { JwtAuthGuard } from 'src/common/guards/jwt-auth.guard'
import { TenantStatusGuard } from 'src/common/guards/tenant-status.guard'
import { RolesGuard } from 'src/common/guards/roles.guard'
import { Roles } from 'src/common/decorators/roles.decorator'
import { CurrentUser } from 'src/common/decorators/current-user.decorator'
import type { AccessTokenPayload } from 'src/common/types/jwt.type'
import { PrismaService } from 'src/common/services/prisma.service'
import { preference, settingsInput, type Preference } from './preferences'

class Write extends createZodDto(
  z.object({ section: z.string(), version: z.number(), value: z.record(z.string(), z.unknown()) }).strict(),
) {}
class Page extends createZodDto(
  z.strictObject({ mode: z.enum(['active', 'trash', 'duplicates']), after: z.string().max(128).optional() }),
) {}

@Controller('workspace-settings')
@UseGuards(JwtAuthGuard, TenantStatusGuard, RolesGuard)
export class PreferencesController {
  constructor(private readonly db: PrismaService) {}
  @Get('company')
  @Header('Cache-Control', 'no-store')
  async company(@CurrentUser('tenantId') tenantId: string) {
    return (await preference(this.db, tenantId, 'company')) ?? null
  }
  @Get()
  @Roles('ADMIN')
  @Header('Cache-Control', 'no-store')
  async read(@CurrentUser('tenantId') tenantId: string) {
    const [rows, staff, stages, contacts, deals] = await Promise.all([
      this.db.$queryRaw<
        Preference[]
      >`SELECT section,version,value FROM "WorkspaceSetting" WHERE "tenantId"=${tenantId} AND section IN ('company','team','ai','automation','marketing','limits','payments')`,
      this.db.user.findMany({
        where: { tenantId, deletedAt: null, identity: { disabledAt: null }, role: { tenantId } },
        select: { id: true, name: true, email: true },
        orderBy: { name: 'asc' },
      }),
      this.db.pipelineStage.findMany({
        where: { tenantId },
        select: { id: true, name: true, pipeline: { select: { name: true } } },
        orderBy: [{ pipelineId: 'asc' }, { order: 'asc' }],
      }),
      this.db.contact.count({ where: { tenantId, deletedAt: null } }),
      this.db.deal.count({ where: { tenantId, deletedAt: null } }),
    ])
    return { rows, staff, stages, usage: { contacts, deals, seats: staff.length } }
  }
  @Put()
  @Roles('ADMIN')
  async write(@CurrentUser() user: AccessTokenPayload, @Body() body: Write) {
    const parsed = settingsInput.safeParse(body)
    if (!parsed.success) throw new BadRequestException('Invalid workspace settings')
    const { tenantId, userId } = user
    const { section, version, value } = parsed.data
    return this.db.$transaction(async (tx) => {
      if (parsed.data.section === 'team') {
        const ids = parsed.data.value.teams.flatMap((g) => g.members)
        if (
          ids.length > 2000 ||
          (await tx.user.count({
            where: { tenantId, id: { in: ids }, deletedAt: null, identity: { disabledAt: null }, role: { tenantId } },
          })) !== ids.length
        )
          throw new BadRequestException('Invalid staff')
      }
      if (parsed.data.section === 'automation') {
        const ids = [...new Set(parsed.data.value.rules.map((r) => r.event).filter((v) => v !== 'new'))]
        if ((await tx.pipelineStage.count({ where: { tenantId, id: { in: ids } } })) !== ids.length)
          throw new BadRequestException('Invalid stage')
      }
      const payload = JSON.stringify(value)
      const n =
        version === 0
          ? await tx.$executeRaw`INSERT INTO "WorkspaceSetting" ("tenantId",section,value) VALUES (${tenantId},${section},${payload}::jsonb) ON CONFLICT DO NOTHING`
          : await tx.$executeRaw`UPDATE "WorkspaceSetting" SET value=${payload}::jsonb,version=version+1,"updatedAt"=now() WHERE "tenantId"=${tenantId} AND section=${section} AND version=${version}`
      if (!n) throw new ConflictException('Settings changed')
      await tx.auditLog.create({
        data: {
          tenantId,
          userId,
          targetId: tenantId,
          targetType: 'WORKSPACE',
          targetName: section,
          action: 'UPDATE',
          changes: { version: { old: version, new: version + 1 } },
        },
      })
      return { section, version: version + 1, value }
    })
  }
  @Get('contacts')
  @Roles('ADMIN')
  @Header('Cache-Control', 'no-store')
  async contacts(@CurrentUser('tenantId') tenantId: string, @Query() { mode, after }: Page) {
    const data =
      mode === 'duplicates'
        ? await this.db.$queryRaw`
    WITH entries AS (
      SELECT id,name,email,phone,company,
        count(*) OVER(PARTITION BY nullif(lower(trim(email)),'')) AS mails,
        count(*) OVER(PARTITION BY nullif(regexp_replace(phone,'[^0-9]','','g'),'')) AS phones
      FROM "Contact" WHERE "tenantId"=${tenantId} AND "deletedAt" IS NULL
    )
    SELECT id,name,email,phone,company FROM entries WHERE id > ${after ?? ''} AND
    ((mails>1 AND nullif(trim(email),'') IS NOT NULL) OR (phones>1 AND nullif(regexp_replace(phone,'[^0-9]','','g'),'') IS NOT NULL))
    ORDER BY id LIMIT 101`
        : await this.db.contact.findMany({
            where: {
              tenantId,
              deletedAt: mode === 'trash' ? { not: null } : null,
              ...(after ? { id: { gt: after } } : {}),
            },
            select: {
              id: true,
              name: true,
              email: true,
              phone: true,
              company: true,
              position: true,
              city: true,
              deletedAt: true,
            },
            orderBy: { id: 'asc' },
            take: 501,
          })
    const rows = data as { id: string }[]
    const limit = mode === 'duplicates' ? 100 : 500
    return { rows: rows.slice(0, limit), after: rows.length > limit ? rows[limit - 1].id : null }
  }
}
