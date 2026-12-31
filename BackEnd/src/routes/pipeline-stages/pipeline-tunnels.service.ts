import { Injectable } from '@nestjs/common'
import { AppException, PipelineStageErrorCode } from 'src/common/errors'
import { PrismaService } from 'src/common/services/prisma.service'
import { PipelineStagesRepository } from './pipeline-stages.repo'

const tunnelFields = { sourceStageId: true, targetStageId: true } as const

@Injectable()
export class PipelineTunnelsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly stages: PipelineStagesRepository,
  ) {}

  list(tenantId: string) {
    return this.prisma.pipelineStageTunnel.findMany({ where: { tenantId }, select: tunnelFields })
  }

  replace(tenantId: string, sourceStageId: string, targetStageId: string) {
    return this.stages.runInTransaction(async (tx) => {
      await this.stages.lockTenant(tx, tenantId)
      const stages = await tx.pipelineStage.findMany({
        where: { tenantId, id: { in: [sourceStageId, targetStageId] } },
        select: { id: true, pipelineId: true },
      })
      if (stages.length !== 2 || stages[0].pipelineId === stages[1].pipelineId) {
        throw AppException.badRequest(
          PipelineStageErrorCode.TUNNEL_TARGET_INVALID,
          'Choose a stage in another pipeline',
        )
      }

      const tunnels = await tx.pipelineStageTunnel.findMany({ where: { tenantId }, select: tunnelFields })
      const next = new Map(tunnels.map((tunnel) => [tunnel.sourceStageId, tunnel.targetStageId]))
      const visited = new Set([sourceStageId])
      for (let id: string | undefined = targetStageId; id; id = next.get(id)) {
        if (visited.has(id)) {
          throw AppException.badRequest(PipelineStageErrorCode.TUNNEL_CYCLE, 'This tunnel creates a cycle')
        }
        visited.add(id)
      }

      return tx.pipelineStageTunnel.upsert({
        where: { tenantId_sourceStageId: { tenantId, sourceStageId } },
        create: { tenantId, sourceStageId, targetStageId },
        update: { targetStageId },
        select: tunnelFields,
      })
    })
  }

  async remove(tenantId: string, sourceStageId: string) {
    await this.stages.runInTransaction(async (tx) => {
      await this.stages.lockTenant(tx, tenantId)
      await tx.pipelineStageTunnel.deleteMany({ where: { tenantId, sourceStageId } })
    })
  }
}
