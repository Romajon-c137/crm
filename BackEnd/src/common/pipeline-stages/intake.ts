import { cycleMember, preference } from '../../routes/tenants/preferences'
import { ConflictException } from '@nestjs/common'
import type { Prisma } from '../../../generated/prisma-client/client'
import { legacyDealStageFor } from './default-pipeline-stages'

export type IntakeSource = 'phone' | 'wazzup' | 'telegram'

export const openStages = {
  where: { kind: 'OPEN' },
  orderBy: [{ order: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
  select: { id: true, name: true, kind: true, legacyKey: true },
} satisfies Prisma.PipelineStageFindManyArgs

export function intakeSection(source: IntakeSource, channelId: string) {
  return 'intake:' + source + ':' + channelId
}
export async function selectedStage(
  tx: Prisma.TransactionClient,
  tenantId: string,
  source: IntakeSource,
  channelId: string,
) {
  const [row] = await tx.$queryRaw<
    { id: string }[]
  >`SELECT value->>'stageId' as id FROM "WorkspaceSetting" WHERE "tenantId"=${tenantId} AND section=${intakeSection(source, channelId)}`
  return row?.id
}
export async function intakeTarget(
  tx: Prisma.TransactionClient,
  tenantId: string,
  source: IntakeSource,
  channelId: string,
) {
  const route = await tx.intakePipeline.findUnique({
    where: { tenantId_source_channelId: { tenantId, source, channelId } },
    select: { pipeline: { select: { stages: openStages } } },
  })
  if (!route) return null
  const id = await selectedStage(tx, tenantId, source, channelId)
  const stage = route.pipeline.stages.find((s) => s.id === id) ?? route.pipeline.stages[0]
  if (!stage) throw new ConflictException('The intake pipeline has no open stage')
  return { stageId: stage.id, stage: legacyDealStageFor(stage) }
}

export async function intakeOwner(tx: Prisma.TransactionClient, tenantId: string, source: IntakeSource) {
  // Intake already locks the tenant before matching a new lead.
  const config = await preference(tx, tenantId, 'team')
  const group = config?.teams.find((g) => g.name === config[source])
  if (group) {
    const staff = await tx.user.findMany({
      where: {
        tenantId,
        id: { in: group.members },
        deletedAt: null,
        identity: { disabledAt: null },
        role: { tenantId },
      },
      select: { id: true },
    })
    const key = 'cursor:' + source
    const [cursor] = await tx.$queryRaw<
      { last: string }[]
    >`SELECT value->>'last' AS last FROM "WorkspaceSetting" WHERE "tenantId"=${tenantId} AND section=${key}`
    const id = cycleMember(
      group.members.filter((member) => staff.some((s) => s.id === member)),
      cursor?.last,
    )
    if (id) {
      await tx.$executeRaw`INSERT INTO "WorkspaceSetting" ("tenantId",section,value) VALUES (${tenantId},${key},${JSON.stringify({ last: id })}::jsonb) ON CONFLICT ("tenantId",section) DO UPDATE SET value=excluded.value,"updatedAt"=now()`
      return { id }
    }
  }
  const owner = await tx.user.findFirst({
    where: { tenantId, deletedAt: null, role: { tenantId, name: 'ADMIN' } },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: { id: true },
  })
  if (!owner) throw new ConflictException('Workspace has no active administrator')
  return owner
}
