import { saveCreationValues } from '../deal-fields/creation'
import { BILAL_WORKSPACE_SLUG } from 'src/common/constants/workspace-features'
import { autoTasks } from '../tenants/preferences'
import { ConflictException, Injectable } from '@nestjs/common'
import { PrismaService } from 'src/common/services/prisma.service'
import { Deal, Prisma } from '../../../generated/prisma-client/client'
import { PrismaClientKnownRequestError } from '../../../generated/prisma-client/internal/prismaNamespace'
import type { DealStage } from '../../../generated/prisma-client/enums'
import { CreateDealBodyType, DealStageType, UpdateDealBodyType } from './deal.model'
import { findFirstOpenStage, legacyDealStageFor } from 'src/common/pipeline-stages/default-pipeline-stages'

// Dual write (R1): the PipelineStage a deal goes into and the legacy
// Deal.stage value written next to it (legacyDealStageFor).
export type DealStageTarget = { stageId: string; stage: DealStage }
type DealClaim = { stageId: string; assignment: { ownerId: string } | { masterId: string } }
export class DealStageRouteChangedError extends Error {}

export async function resolveRoutedStageWith(
  client: Pick<Prisma.TransactionClient, 'pipelineStage'>,
  tenantId: string,
  initialStageId: string,
): Promise<DealStageTarget | null> {
  const visited = new Set<string>()
  let stageId = initialStageId
  while (!visited.has(stageId)) {
    visited.add(stageId)
    const stage = await client.pipelineStage.findFirst({
      where: { id: stageId, tenantId },
      select: {
        id: true,
        kind: true,
        legacyKey: true,
        pipelineId: true,
        outboundTunnel: { select: { targetStageId: true } },
      },
    })
    if (!stage) return null
    const nextStageId = stage.outboundTunnel?.targetStageId
    if (!nextStageId) return { stageId: stage.id, stage: legacyDealStageFor(stage) }
    stageId = nextStageId
  }
  return null
}

@Injectable()
export class DealRepository {
  constructor(private readonly prismaService: PrismaService) {}

  findAllByTenant(filters?: {
    ownerId?: string
    dateFrom?: string
    dateTo?: string
    search?: string
    // Opt-in: only the board hides archived deals.
    excludeArchived?: boolean
    activeClientsOnly?: boolean
    pipelineId?: string
    defaultPipelineOnly?: boolean
    visibility?: Prisma.DealWhereInput
  }) {
    return this.prismaService.deal.findMany({
      where: {
        deletedAt: null,
        ...(filters?.pipelineId && { pipelineStage: { pipelineId: filters.pipelineId } }),
        AND: [
          ...(filters?.defaultPipelineOnly
            ? [{ OR: [{ stageId: null }, { pipelineStage: { pipeline: { isDefault: true } } }] }]
            : []),
          ...(filters?.visibility ? [filters.visibility] : []),
          ...(filters?.activeClientsOnly
            ? [
                {
                  OR: [
                    { pipelineStage: { kind: 'OPEN' as const } },
                    { stageId: null, stage: { notIn: ['CLOSED_WON' as const, 'CLOSED_LOST' as const] } },
                  ],
                },
              ]
            : []),
        ],
        ...(filters?.activeClientsOnly && { contact: { deletedAt: null } }),
        ...(filters?.excludeArchived && { archivedAt: null }),
        ...(filters?.ownerId && { ownerId: filters.ownerId }),
        ...((filters?.dateFrom || filters?.dateTo) && {
          closeDate: {
            ...(filters?.dateFrom && { gte: new Date(filters.dateFrom) }),
            ...(filters?.dateTo && { lte: new Date(filters.dateTo) }),
          },
        }),
        ...(filters?.search && {
          OR: [
            { title: { contains: filters.search, mode: 'insensitive' } },
            { contact: { name: { contains: filters.search, mode: 'insensitive' } } },
            { contact: { company: { contains: filters.search, mode: 'insensitive' } } },
          ],
        }),
      },
      include: {
        contact: { select: { id: true, name: true, company: true, phone: true, address: true, city: true } },
        owner: { select: { id: true, name: true } },
        master: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: 'desc' },
    })
  }

  findDealsByStage(stage: DealStageType, filters?: { ownerId?: string }) {
    return this.prismaService.deal.findMany({
      where: {
        stage: stage,
        deletedAt: null,
        ...(filters?.ownerId && { ownerId: filters.ownerId }),
      },
      include: {
        contact: { select: { id: true, name: true } },
        owner: { select: { id: true, name: true } },
      },
    })
  }

  findOne(dealId: string, filters?: { ownerId?: string }) {
    return this.prismaService.deal.findFirst({
      where: {
        id: dealId,
        deletedAt: null,
        ...(filters?.ownerId && { ownerId: filters.ownerId }),
      },
      include: {
        contact: true,
        pipelineStage: { select: { name: true } },
        owner: { select: { id: true, name: true, email: true } },
        master: { select: { id: true, name: true } },
        tasks: {
          orderBy: { createdAt: 'asc' },
          include: { assignee: { select: { id: true, name: true, email: true } } },
        },
        activities: { orderBy: { date: 'desc' }, take: 20 },
        aiSuggestions: { orderBy: { createdAt: 'desc' } },
      },
    })
  }

  // Stage lookups for deal writes; tenantId is always explicit, so a stageId of
  // another tenant is never found.
  findStageById(tenantId: string, stageId: string) {
    return this.prismaService.pipelineStage.findFirst({
      where: { id: stageId, tenantId },
      select: {
        id: true,
        kind: true,
        legacyKey: true,
        name: true,
        pipelineId: true,
        outboundTunnel: { select: { targetStageId: true } },
      },
    })
  }

  async resolveRoutedStage(tenantId: string, initialStageId: string): Promise<DealStageTarget | null> {
    return resolveRoutedStageWith(this.prismaService, tenantId, initialStageId)
  }

  findFirstOpenStage(tenantId: string) {
    return findFirstOpenStage(this.prismaService, tenantId)
  }

  // Non-throwing: a tenant may have deleted the default stage with this key.
  findStageByLegacyKey(tenantId: string, legacyKey: DealStageType) {
    return this.prismaService.pipelineStage.findFirst({
      where: { tenantId, legacyKey },
      select: { id: true, name: true },
    })
  }

  create(data: CreateDealBodyType & {ownerId:string;title:string}, target: DealStageTarget, user: {tenantId:string;userId:string;role:string}) {
    return this.prismaService.$transaction(async (tx) => {
      const fields = data.fieldValues
      if (fields && Object.keys(fields).length)
        await tx.$queryRaw`SELECT id FROM "Tenant" WHERE id = ${user.tenantId} FOR NO KEY UPDATE`
      const created = await tx.deal.create({
        data: {
          ownerId: data.ownerId,
          title: data.title,
          value: data.value ?? 0,
          stage: target.stage,
          stageId: target.stageId,
          contactId: data.contactId,
          closeDate: data.closeDate ?? null,
          note: data.note ?? null,
          deadline: data.deadline ? new Date(data.deadline) : null,
        } as Prisma.DealUncheckedCreateInput,
      })
      if (fields && Object.keys(fields).length) await saveCreationValues(tx,user,target.stageId,created.id,fields)
      await autoTasks(tx, created, 'new')
      return created
    })
  }

  findActiveOwner(tenantId: string, id: string) {
    return this.prismaService.user.findFirst({
      where: { id, tenantId, deletedAt: null },
      select: { name: true },
    })
  }

  async saveCard(
    current: { id: string; tenantId: string; updatedAt: Date },
    data: Prisma.DealUncheckedUpdateInput,
    recordChanges: (updated: Deal, tx: Prisma.TransactionClient) => Promise<void>,
    move?: { requested: DealStageTarget; target: DealStageTarget; claim?: DealClaim },
  ) {
    try {
      return await this.prismaService.$transaction(async (tx) => {
        if (move) {
          await tx.$queryRaw`SELECT id FROM "Tenant" WHERE id = ${current.tenantId} FOR UPDATE`
          const target = await resolveRoutedStageWith(tx, current.tenantId, move.requested.stageId)
          if (!target || target.stageId !== move.target.stageId) throw new DealStageRouteChangedError()
          data = { ...data, ...target, ...move.claim?.assignment }
        }
        const updated = await tx.deal.update({
          where: { id: current.id, tenantId: current.tenantId, updatedAt: current.updatedAt, deletedAt: null },
          data,
        })
        if (move) await autoTasks(tx, updated, 'stage')
        await recordChanges(updated, tx)
        return updated
      })
    } catch (error) {
      if (
        error instanceof DealStageRouteChangedError ||
        (error instanceof PrismaClientKnownRequestError && error.code === 'P2025')
      ) {
        throw new ConflictException('Deal changed while saving')
      }
      throw error
    }
  }

  update(dealId: string, { deadline, ...data }: UpdateDealBodyType) {
    return this.prismaService.deal.update({
      where: { id: dealId, deletedAt: null },
      data: { ...data, ...(deadline !== undefined && { deadline: deadline === null ? null : new Date(deadline) }) },
    })
  }

  async hasCardDeadline(tenantId: string) {
    return !!(await this.prismaService.tenant.findFirst({
      where: { id: tenantId, slug: BILAL_WORKSPACE_SLUG },
      select: { id: true },
    }))
  }

  updateAssignedDeadline(tenantId: string, dealId: string, userId: string, deadline: string | null) {
    return this.prismaService.deal.update({
      where: { id: dealId, tenantId, deletedAt: null, OR: [{ ownerId: userId }, { masterId: userId }] },
      data: { deadline: deadline ? new Date(deadline) : null },
    })
  }

  findMasterPipeline(tenantId: string) {
    return this.prismaService.pipeline.findFirst({
      where: { tenantId, assignMasterOnClaim: true },
      select: { id: true },
    })
  }

  async isFirstOpenStage(tenantId: string, stageId: string) {
    const source = await this.prismaService.pipelineStage.findFirst({
      where: { id: stageId, tenantId, kind: 'OPEN' },
      select: { pipelineId: true },
    })
    if (!source) return false

    const first = await this.prismaService.pipelineStage.findFirst({
      where: { tenantId, pipelineId: source.pipelineId, kind: 'OPEN' },
      orderBy: [{ order: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
      select: { id: true },
    })
    return first?.id === stageId
  }

  updateStage(
    dealId: string,
    tenantId: string,
    requestedTarget: DealStageTarget,
    authorizedTarget: DealStageTarget,
    expected: { stageId: string | null; ownerId: string; masterId: string | null },
    claim?: DealClaim,
  ): Promise<Deal> {
    return this.prismaService.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Tenant" WHERE id = ${tenantId} FOR UPDATE`
      const currentTarget = await resolveRoutedStageWith(tx, tenantId, requestedTarget.stageId)
      if (!currentTarget || currentTarget.stageId !== authorizedTarget.stageId) {
        throw new DealStageRouteChangedError()
      }
      const result = await tx.deal.update({
        where: {
          id: dealId,
          tenantId,
          deletedAt: null,
          stageId: expected.stageId,
          ownerId: expected.ownerId,
          masterId: expected.masterId,
        },
        data: { stage: currentTarget.stage, stageId: currentTarget.stageId, ...claim?.assignment },
      })
      if (expected.stageId !== result.stageId) await autoTasks(tx, result, 'stage')
      return result
    })
  }

  softDelete(dealId: string) {
    return this.prismaService.deal.update({
      where: { id: dealId, deletedAt: null },
      data: { deletedAt: new Date() },
    })
  }

  // Bulk archive / unarchive. tenantId and deletedAt are explicit, not left to
  // the tenant extension; ids that do not match are skipped. Returns { count }.
  archiveMany(tenantId: string, dealIds: string[], filters?: { ownerId?: string; visibility?: Prisma.DealWhereInput }) {
    return this.prismaService.deal.updateMany({
      where: {
        id: { in: dealIds },
        tenantId,
        deletedAt: null,
        archivedAt: null,
        ...(filters?.ownerId && { ownerId: filters.ownerId }),
        ...(filters?.visibility && { AND: [filters.visibility] }),
      },
      data: { archivedAt: new Date() },
    })
  }

  unarchiveMany(
    tenantId: string,
    dealIds: string[],
    filters?: { ownerId?: string; visibility?: Prisma.DealWhereInput },
  ) {
    return this.prismaService.deal.updateMany({
      where: {
        id: { in: dealIds },
        tenantId,
        deletedAt: null,
        archivedAt: { not: null },
        ...(filters?.ownerId && { ownerId: filters.ownerId }),
        ...(filters?.visibility && { AND: [filters.visibility] }),
      },
      data: { archivedAt: null },
    })
  }

  // Create new Deal in an already resolved stage (for Excel Import)
  createWithStage(
    data: {
      ownerId: string
      title: string
      value: number
      contactId: string
      closeDate?: Date | null
      note?: string | null
    } & DealStageTarget & { tenantId?: string },
    client: Pick<Prisma.TransactionClient, 'deal'> = this.prismaService,
  ): Promise<Deal> {
    return client.deal.create({
      data: {
        ...(data.tenantId && { tenantId: data.tenantId }),
        ownerId: data.ownerId,
        title: data.title,
        value: data.value,
        stage: data.stage,
        stageId: data.stageId,
        contactId: data.contactId,
        closeDate: data.closeDate ?? null,
        note: data.note ?? null,
      },
    })
  }
}
