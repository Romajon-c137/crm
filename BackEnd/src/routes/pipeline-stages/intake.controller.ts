import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Header,
  NotFoundException,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common'
import { createZodDto } from 'nestjs-zod'
import { z } from 'zod'
import { ROLE } from 'src/common/constants/role.constanst'
import { CurrentUser } from 'src/common/decorators/current-user.decorator'
import { Roles } from 'src/common/decorators/roles.decorator'
import { JwtAuthGuard } from 'src/common/guards/jwt-auth.guard'
import { RolesGuard } from 'src/common/guards/roles.guard'
import { TenantStatusGuard } from 'src/common/guards/tenant-status.guard'
import { openStages, selectedStage, intakeSection } from 'src/common/pipeline-stages/intake'
import { PrismaService } from 'src/common/services/prisma.service'
import type { Prisma } from '../../../generated/prisma-client/client'

const channel = z
  .object({ source: z.enum(['phone', 'wazzup', 'telegram']), channelId: z.string().min(1).max(150) })
  .strict()
class ChannelQuery extends createZodDto(channel) {}
class RoutingInput extends createZodDto(
  channel.extend({
    pipelineId: z.string().min(1).max(150).nullable(),
    stageId: z.string().min(1).max(150).nullable().optional(),
  }),
) {}

import {current} from '../inbox/channel'
async function checkChannel(tx: Prisma.TransactionClient, tenantId: string, { source, channelId }: ChannelQuery) {
  const found =
    source === 'phone'
      ? await tx.telephonyConnection.findFirst({
          where: { tenantId, id: channelId, enabled: true },
          select: { id: true },
        })
      : source === 'telegram'
        ? await tx.telegramBot.findFirst({
            where: { tenantId, id: channelId, credential: { not: null } },
            select: { id: true },
          })
        : (await current(tx,tenantId))?.channelId===channelId
  if (!found) throw new NotFoundException()
  return { tenantId, source, channelId }
}

@Controller('intake-pipeline')
@UseGuards(JwtAuthGuard, TenantStatusGuard, RolesGuard)
@Roles(ROLE.ADMIN)
export class IntakeController {
  constructor(private readonly db: PrismaService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  async get(@CurrentUser('tenantId') tenantId: string, @Query() query: ChannelQuery) {
    return this.db.$transaction(async (tx) => {
      const key = await checkChannel(tx, tenantId, query)
      const route = await tx.intakePipeline.findUnique({ where: { tenantId_source_channelId: key } })
      const pipelines = await tx.pipeline.findMany({
        where: { tenantId },
        orderBy: [{ isDefault: 'desc' }, { name: 'asc' }, { id: 'asc' }],
        select: { id: true, name: true, stages: openStages },
      })
      const id = route ? await selectedStage(tx, tenantId, key.source, key.channelId) : null
      return {
        stageId: pipelines.find((p) => p.id === route?.pipelineId)?.stages.find((s) => s.id === id)?.id ?? null,
        pipelineId: route?.pipelineId ?? null,
        options: pipelines.map((p) => ({
          id: p.id,
          name: p.name,
          stage: p.stages[0]?.name ?? null,
          stages: p.stages.map(({ id, name }) => ({ id, name })),
        })),
      }
    })
  }

  @Put()
  async set(@CurrentUser('tenantId') tenantId: string, @Body() input: RoutingInput) {
    return this.db.$transaction(async (tx) => {
      const key = await checkChannel(tx, tenantId, input)
      const { pipelineId, stageId } = input
      if (!pipelineId && stageId) throw new BadRequestException()
      const section = intakeSection(key.source, key.channelId)
      if (pipelineId === null) {
        await tx.intakePipeline.deleteMany({ where: key })
      } else {
        const stage = await tx.pipelineStage.findFirst({
          where: { tenantId, pipelineId, kind: 'OPEN', ...(stageId ? { id: stageId } : {}) },
          select: { id: true },
        })
        if (!stage) throw new NotFoundException()
        await tx.intakePipeline.upsert({
          where: { tenantId_source_channelId: key },
          create: { ...key, pipelineId },
          update: { pipelineId },
        })
      }
      if (stageId) {
        await tx.$executeRaw`INSERT INTO "WorkspaceSetting" ("tenantId",section,value) VALUES (${tenantId},${section},${JSON.stringify({ stageId })}::jsonb) ON CONFLICT ("tenantId",section) DO UPDATE SET value=excluded.value,"updatedAt"=now(),version="WorkspaceSetting".version+1`
      } else {
        await tx.$executeRaw`DELETE FROM "WorkspaceSetting" WHERE "tenantId"=${tenantId} AND section=${section}`
      }
      return { pipelineId, stageId: stageId ?? null }
    })
  }
}
