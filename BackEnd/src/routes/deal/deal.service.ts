import { ForbiddenException, Injectable } from '@nestjs/common'
import { AppException, ContactErrorCode, DealErrorCode, TaskErrorCode } from 'src/common/errors'
import { ROLE } from 'src/common/constants/role.constanst'
import {
  CreateDealBodyType,
  DealStageConst,
  DealDeadlineSchema,
  DealStageType,
  DealCardRes,
  UpdateDealBodyType,
  UpdateDealCardBodyType,
  DealCardSchema,
  AnalyzeDealBodyType,
  AnalyzeDealResType,
  GetPipelineQueryType,
  GetBoardQueryType,
  BoardDealCardRes,
  BoardDealCardSchema,
  UpdateDealStageBodyType,
} from './deal.model'
import { DealRepository, DealStageRouteChangedError, DealStageTarget } from './deal.repo'
import { TaskRepository } from './task.repo'
import { CreateTaskBodyType, UpdateTaskBodyType } from './task.model'
import { AiService } from '../ai/ai.service'
import { ContactsRepository } from '../contacts/contacts.repo'
import { RedisService } from 'src/common/services/redis.service'
import { AuditLogsService } from '../audit-logs/audit-logs.service'
import { CaslAbilityFactory } from 'src/common/casl/casl-ability.factory'
import { subject } from '@casl/ability'
import { Deal, Prisma } from '../../../generated/prisma-client/client'
import { AuditLogChanges } from '../audit-logs/audit-logs.model'
import { PipelineStagesRepository } from '../pipeline-stages/pipeline-stages.repo'
import { rootLogger } from 'src/common/logger/root-logger'
import { defaultPipelineId, legacyDealStageFor } from 'src/common/pipeline-stages/default-pipeline-stages'
import { PrismaClientKnownRequestError } from '../../../generated/prisma-client/internal/prismaNamespace'

const log = rootLogger.child({ context: 'DealService' })

export function getChangesDiff(
  oldObj: Record<string, Prisma.InputJsonValue>,
  newObj: Record<string, Prisma.InputJsonValue>,
): AuditLogChanges {
  const diff: AuditLogChanges = {}
  const ignoredFields = ['updatedAt', 'createdAt', 'deletedAt', 'tenantId', 'id']
  for (const key of Object.keys(newObj)) {
    if (ignoredFields.includes(key)) continue
    const oldVal = oldObj[key]
    const newVal = newObj[key]
    // Compare by JSON representation so objects/arrays and Decimal/Date (via toJSON) diff correctly
    const strOld = oldVal !== null && oldVal !== undefined ? JSON.stringify(oldVal) : ''
    const strNew = newVal !== null && newVal !== undefined ? JSON.stringify(newVal) : ''
    if (strOld !== strNew) {
      if (oldVal === null && newVal === undefined) continue
      if (oldVal === undefined && newVal === null) continue
      diff[key] = {
        old: oldVal !== undefined ? oldVal : null,
        new: newVal !== undefined ? newVal : null,
      }
    }
  }
  return diff
}

const invalidStage = (message: string) => AppException.unprocessable(DealErrorCode.INVALID_STAGE, message)

// The stage was found, then deleted concurrently before the deal write: the
// write fails on Deal_stageId_fkey. Other FK violations are not stage errors.
const isStageForeignKeyError = (error: unknown) =>
  error instanceof PrismaClientKnownRequestError && error.code === 'P2003' && error.message.includes('stageId')

// PATCH /deals/:id edits only these columns. The body is not validated by a
// DTO, so stage/stageId (dual write) and the rest of the
// row must not reach prisma.deal.update from it.
const pickUpdatableDealFields = (body: UpdateDealBodyType): UpdateDealBodyType => {
  const data: UpdateDealBodyType = {}
  if (body.title !== undefined) data.title = body.title
  if (body.ownerId !== undefined) data.ownerId = body.ownerId
  if (body.value !== undefined) data.value = body.value
  if (body.closeDate !== undefined) data.closeDate = body.closeDate
  if (body.deadline !== undefined) {
    const deadline = DealDeadlineSchema.nullable().safeParse(body.deadline)
    if (!deadline.success) throw AppException.badRequest(DealErrorCode.INVALID_DEADLINE, 'Invalid deal deadline')
    data.deadline = deadline.data
  }
  if (body.note !== undefined) data.note = body.note
  return data
}

@Injectable()
export class DealService {
  constructor(
    private readonly dealRepo: DealRepository,
    private readonly aiService: AiService,
    private readonly contactsRepo: ContactsRepository,
    private readonly taskRepo: TaskRepository,
    private readonly redisService: RedisService,
    private readonly auditLogsService: AuditLogsService,
    private readonly caslAbilityFactory: CaslAbilityFactory,
    private readonly pipelineStagesRepo: PipelineStagesRepository,
  ) {}

  async create(tenantId: string, data: CreateDealBodyType, user: { userId: string; role: string; tenantId: string }) {
    const ability = await this.caslAbilityFactory.createForUser(user)

    const ownerId = data.ownerId?.trim() || user.userId
    if (data.deadline && user.role !== ROLE.ADMIN && ownerId !== user.userId)
      throw AppException.forbidden(DealErrorCode.FORBIDDEN_DEADLINE, 'Only assignees can edit the deadline')
    // Check Deal creation permission
    if (ability.cannot('create', subject('Deal', { ownerId }))) {
      throw AppException.forbidden(DealErrorCode.FORBIDDEN_CREATE, 'You do not have permission to create a deal')
    }

    if (ownerId !== user.userId && !(await this.contactsRepo.isWorkspaceMember(tenantId, ownerId))) {
      throw AppException.forbidden(DealErrorCode.FORBIDDEN_OWNER_SELF_ONLY, 'Owner is not a member of this workspace')
    }

    const contact = await this.contactsRepo.findActiveInTenant(tenantId, data.contactId)
    if (!contact || (ability.cannot('manage', 'all') && ability.cannot('read', subject('Contact', contact)))) {
      throw AppException.notFound(ContactErrorCode.NOT_FOUND, 'Contact not found')
    }

    const target = await this.resolveStageTarget(tenantId, data, { required: false })
    const policy = await this.caslAbilityFactory.getPipelineVisibility(user, ability)
    if (policy && !policy.stageVisible(target.stageId)) {
      throw AppException.forbidden(DealErrorCode.FORBIDDEN_CREATE, 'You cannot create a deal in this stage')
    }
    const deal = await this.writeDealStage(() => this.dealRepo.create({ ...data, ownerId, title: data.title?.trim() || contact.name }, target, user))
    await this.redisService.invalidateTenantCache(tenantId)

    const changes: AuditLogChanges = {}
    for (const [key, val] of Object.entries(deal)) {
      if (['createdAt', 'updatedAt', 'deletedAt', 'id', 'tenantId', 'stageId'].includes(key)) continue
      changes[key] = { old: null, new: val }
    }
    await this.auditLogsService.logAction({
      tenantId,
      userId: user.userId,
      action: 'CREATE',
      targetType: 'DEAL',
      targetId: deal.id,
      targetName: deal.title,
      changes,
    })

    return deal
  }

  async getPipleline(
    tenantId: string,
    user: { userId: string; role: string; tenantId: string },
    query: GetPipelineQueryType,
  ) {
    const deals = await this.findPipelineDeals(user, query)

    const stageMap: Record<DealStageType, DealCardRes[]> = {
      [DealStageConst.PROSPECT]: [],
      [DealStageConst.QUALIFIED]: [],
      [DealStageConst.PROPOSAL]: [],
      [DealStageConst.CLOSED_WON]: [],
      [DealStageConst.CLOSED_LOST]: [],
    }
    deals.forEach((deal) => {
      const parsed = DealCardSchema.parse(deal)
      stageMap[deal.stage].push(parsed)
    })
    return stageMap
  }

  // Same permissions and filters as getPipleline, grouped by stageId into the
  // tenant's pipeline stages. A deal without stageId falls back to the stage
  // whose legacyKey matches Deal.stage (R1 dual write). Unlike the pipeline,
  // archived deals are left out unless includeArchived=true.
  async getBoard(tenantId: string, user: { userId: string; role: string; tenantId: string }, query: GetBoardQueryType) {
    const pipelineId = query.pipelineId === defaultPipelineId(tenantId) ? undefined : query.pipelineId
    const deals = await this.findPipelineDeals(user, query, {
      excludeArchived: query.includeArchived !== 'true',
      pipelineId,
      defaultPipelineOnly: !pipelineId,
    })
    const stages = await (pipelineId
      ? this.pipelineStagesRepo.findAll(tenantId, undefined, pipelineId)
      : this.pipelineStagesRepo.findAll(tenantId))

    const policy = await this.caslAbilityFactory.getPipelineVisibility(user)
    const stagesWithDeals = new Set(deals.map(({ stageId, stage }) => stageId ?? stage))
    const columns = stages
      .filter(
        (stage) =>
          !policy ||
          policy.stageVisible(stage.id) ||
          stagesWithDeals.has(stage.id) ||
          (stage.legacyKey && stagesWithDeals.has(stage.legacyKey)),
      )
      .map((stage) => ({
        stage: {
          id: stage.id,
          name: stage.name,
          color: stage.color,
          order: stage.order,
          kind: stage.kind,
          probability: stage.probability,
          ...(stage.hiddenWhenWorking !== undefined && { hiddenWhenWorking: stage.hiddenWhenWorking }),
        },
        deals: [] as BoardDealCardRes[],
      }))
    const columnByStageId = new Map(columns.map((column) => [column.stage.id, column]))
    const columnByLegacyKey = new Map(
      stages.filter((stage) => stage.legacyKey).map((stage) => [stage.legacyKey, columnByStageId.get(stage.id)]),
    )

    deals.forEach((deal) => {
      const column = deal.stageId ? columnByStageId.get(deal.stageId) : columnByLegacyKey.get(deal.stage)
      if (!column) {
        log.warn({ event: 'deal.board_stage_missing', tenantId, dealId: deal.id, stageId: deal.stageId })
        return
      }
      column.deals.push(BoardDealCardSchema.parse({ ...deal, ...(policy && { canOpen: policy.canOpen(deal) }) }))
    })
    return columns
  }

  // CASL checks and filters shared by GET /deals/pipeline and GET /deals/board.
  private async findPipelineDeals(
    user: { userId: string; role: string; tenantId: string },
    query: GetPipelineQueryType,
    {
      excludeArchived = false,
      pipelineId,
      defaultPipelineOnly,
      activeClientsOnly,
    }: {
      excludeArchived?: boolean
      pipelineId?: string
      defaultPipelineOnly?: boolean
      activeClientsOnly?: boolean
    } = {},
  ) {
    const ability = await this.caslAbilityFactory.createForUser(user)
    const filters: {
      ownerId?: string
      dateFrom?: string
      dateTo?: string
      search?: string
      excludeArchived?: boolean
    } = {}
    const policy = await this.caslAbilityFactory.getPipelineVisibility(user, ability)
    if (!policy && ability.cannot('read', 'Deal')) {
      throw AppException.forbidden(DealErrorCode.FORBIDDEN_LIST, 'You do not have permission to view deals')
    }
    if (policy && pipelineId && !policy.pipelineVisible(pipelineId)) {
      throw AppException.notFound(DealErrorCode.NOT_FOUND, 'Pipeline not found')
    }

    if (!policy && ability.cannot('read', subject('Deal', { ownerId: 'other' }))) {
      filters.ownerId = user.userId
    } else if (query.ownerId) {
      filters.ownerId = query.ownerId
    }

    // closeDate range — no security check, dates don't affect data visibility
    if (query.dateFrom) filters.dateFrom = query.dateFrom
    if (query.dateTo) filters.dateTo = query.dateTo
    if (query.search) filters.search = query.search
    if (excludeArchived) filters.excludeArchived = true

    return this.dealRepo.findAllByTenant({
      ...filters,
      ...(policy && { visibility: policy.dealFilter }),
      ...(pipelineId && { pipelineId }),
      ...(defaultPipelineOnly && { defaultPipelineOnly }),
      ...(activeClientsOnly && { activeClientsOnly }),
    })
  }

  async getActiveChatClients(user: { userId: string; role: string; tenantId: string }) {
    const ability = await this.caslAbilityFactory.createForUser(user)
    const policy = await this.caslAbilityFactory.getPipelineVisibility(user, ability)
    if (!policy && ability.cannot('read', 'Deal')) return []

    const deals = await this.findPipelineDeals(user, user.role === ROLE.ADMIN ? {} : { ownerId: user.userId }, {
      excludeArchived: true,
      activeClientsOnly: true,
    })
    const clients = new Map<string, { id: string; name: string; phone: string | null; dealId: string; ownerId: string }>()
    for (const deal of deals) {
      const { contact } = deal
      if (user.role !== ROLE.ADMIN && deal.ownerId !== user.userId) continue
      if (!contact || clients.has(contact.id)) continue
      if (policy ? !policy.canOpen(deal) : ability.cannot('read', subject('Deal', deal))) continue
      clients.set(contact.id, { id: contact.id, name: contact.name, phone: contact.phone, dealId: deal.id, ownerId: deal.ownerId })
    }
    return [...clients.values()]
  }

  async getDealById(dealId: string, tenantId: string, user: { userId: string; role: string; tenantId: string }) {
    const deal = await this.dealRepo.findOne(dealId)
    if (!deal || deal.tenantId !== tenantId) {
      throw AppException.notFound(DealErrorCode.NOT_FOUND, 'Deal not found')
    }

    const accessFor = await this.getDealAccessPolicy(user)
    const access = accessFor(deal)
    const masterEnabled = !!(await this.dealRepo.findMasterPipeline(tenantId))
    return { ...deal, ...(masterEnabled && { masterEnabled }), ...access }
  }

  async getDealAccessPolicy(user: { userId: string; role: string; tenantId: string }) {
    const ability = await this.caslAbilityFactory.createForUser(user)
    const policy = await this.caslAbilityFactory.getPipelineVisibility(user, ability)
    return (deal: Deal) => {
      if (
        deal.tenantId !== user.tenantId ||
        (policy ? !policy.canOpen(deal) : ability.cannot('read', subject('Deal', deal)))
      ) {
        throw AppException.notFound(DealErrorCode.NOT_FOUND, 'Deal not found')
      }
      const assignment = subject('Deal', policy?.assignmentSubject(deal) ?? deal)
      return {
        canEdit: ability.can('update', assignment),
        canMove: ability.can('move', assignment),
        canDelete: ability.can('delete', subject('Deal', deal)),
      }
    }
  }

  async getHistory(
    dealId: string,
    tenantId: string,
    user: { userId: string; role: string; tenantId: string },
    cursor?: string,
  ) {
    await this.getDealById(dealId, tenantId, user)
    return this.auditLogsService.getTargetHistory(tenantId, 'DEAL', dealId, cursor)
  }

  async updateCard(
    dealId: string,
    tenantId: string,
    body: UpdateDealCardBodyType,
    user: { userId: string; role: string; tenantId: string },
  ) {
    const current = await this.dealRepo.findOne(dealId)
    const ability = await this.caslAbilityFactory.createForUser(user)
    const policy = await this.caslAbilityFactory.getPipelineVisibility(user, ability)
    if (
      !current ||
      current.tenantId !== tenantId ||
      (policy ? !policy.canOpen(current) : ability.cannot('read', subject('Deal', current)))
    ) {
      throw AppException.notFound(DealErrorCode.NOT_FOUND, 'Deal not found')
    }

    const { stageId, contactId, ownerId, deadline, ...fields } = body
    const assignment = subject('Deal', policy?.assignmentSubject(current) ?? current)
    if (
      (contactId !== undefined || ownerId !== undefined || deadline !== undefined || Object.keys(fields).length) &&
      ability.cannot('update', assignment)
    ) {
      throw AppException.notFound(DealErrorCode.NOT_FOUND, 'Deal not found')
    }
    if (
      deadline !== undefined &&
      user.role !== ROLE.ADMIN &&
      current.ownerId !== user.userId &&
      current.masterId !== user.userId &&
      (await this.dealRepo.hasCardDeadline(tenantId))
    ) {
      throw AppException.forbidden(DealErrorCode.FORBIDDEN_DEADLINE, 'Only assignees can edit the deadline')
    }
    const owner = ownerId === undefined ? undefined : await this.dealRepo.findActiveOwner(tenantId, ownerId)
    if (
      ownerId !== undefined &&
      (!owner ||
        ability.cannot('update', subject('Deal', current)) ||
        ability.cannot('update', subject('Deal', { ...current, ownerId })))
    ) {
      throw AppException.forbidden(DealErrorCode.FORBIDDEN_OWNER_SELF_ONLY, 'You cannot transfer this deal')
    }

    const requested =
      stageId === undefined ? undefined : await this.resolveStageTarget(tenantId, { stageId }, { required: true })
    if (requested && ability.cannot('move', assignment)) {
      throw AppException.forbidden(DealErrorCode.FORBIDDEN_MOVE, 'You cannot move this deal')
    }
    const target = requested && (await this.dealRepo.resolveRoutedStage(tenantId, requested.stageId))
    if (requested && !target) throw invalidStage('Invalid pipeline tunnel route')
    const move =
      requested && target
        ? {
            requested,
            target,
            claim: await this.resolveClaim(tenantId, current.stageId, target.stageId, user.userId),
          }
        : undefined
    if (
      target &&
      policy &&
      !policy.canRead({ ...current, ...(ownerId !== undefined && { ownerId }), ...target, ...move?.claim?.assignment })
    ) {
      throw AppException.forbidden(DealErrorCode.FORBIDDEN_MOVE, 'You cannot move this deal to the selected stage')
    }
    const finalStage = target ? await this.dealRepo.findStageById(tenantId, target.stageId) : undefined
    const contact = contactId === undefined ? undefined : await this.contactsRepo.findOne(contactId)
    if (
      contactId !== undefined &&
      (!contact || contact.tenantId !== tenantId || ability.cannot('read', subject('Contact', contact)))
    ) {
      throw AppException.notFound(ContactErrorCode.NOT_FOUND, 'Contact not found')
    }

    const updated = await this.writeDealStage(() =>
      this.dealRepo.saveCard(
        current,
        {
          ...fields,
          ownerId,
          contactId,
          ...(deadline !== undefined && { deadline: deadline ? new Date(deadline) : null }),
        },
        async (saved, tx) => {
          const changes = getChangesDiff(current, saved)
          if (changes.stageId) {
            changes.stageId.old ??= current.stage
            changes.stageName = { old: current.pipelineStage?.name ?? null, new: finalStage?.name ?? null }
          }
          if (changes.ownerId && owner && saved.ownerId === ownerId)
            changes.ownerName = { old: current.owner.name, new: owner.name }
          if (changes.contactId && contact) changes.contactName = { old: current.contact.name, new: contact.name }
          if (Object.keys(changes).length > 0) {
            await this.auditLogsService.logAction(
              {
                tenantId,
                userId: user.userId,
                action: 'UPDATE',
                targetType: 'DEAL',
                targetId: dealId,
                targetName: saved.title,
                changes,
              },
              tx,
            )
          }
        },
        move,
      ),
    )
    await this.redisService.invalidateTenantCache(tenantId)
    return updated
  }

  async update(
    dealId: string,
    tenantId: string,
    body: UpdateDealBodyType,
    user: { userId: string; role: string; tenantId: string },
  ) {
    const oldDeal = await this.dealRepo.findOne(dealId)
    if (!oldDeal) {
      throw AppException.notFound(DealErrorCode.NOT_FOUND, 'Deal not found')
    }

    const ability = await this.caslAbilityFactory.createForUser(user)
    const policy = await this.caslAbilityFactory.getPipelineVisibility(user, ability)
    if (
      (policy && !policy.canRead(oldDeal)) ||
      ability.cannot('update', subject('Deal', policy?.assignmentSubject(oldDeal) ?? oldDeal))
    ) {
      throw AppException.notFound(DealErrorCode.NOT_FOUND, 'Deal not found')
    }

    const data = pickUpdatableDealFields(body)
    if (
      data.deadline !== undefined &&
      user.role !== ROLE.ADMIN &&
      oldDeal.ownerId !== user.userId &&
      oldDeal.masterId !== user.userId &&
      (await this.dealRepo.hasCardDeadline(tenantId))
    ) {
      throw AppException.forbidden(DealErrorCode.FORBIDDEN_DEADLINE, 'Only assignees can edit the deadline')
    }
    if (
      data.ownerId &&
      (ability.cannot('update', subject('Deal', oldDeal)) ||
        ability.cannot('update', subject('Deal', { ...oldDeal, ownerId: data.ownerId })) ||
        !(await this.contactsRepo.isWorkspaceMember(tenantId, data.ownerId)))
    ) {
      throw AppException.forbidden(DealErrorCode.FORBIDDEN_OWNER_SELF_ONLY, 'You cannot transfer this deal')
    }
    const updated = await this.dealRepo.update(dealId, data)
    await this.redisService.invalidateTenantCache(tenantId)

    const changes = getChangesDiff(oldDeal, data)
    if (Object.keys(changes).length > 0) {
      await this.auditLogsService.logAction({
        tenantId,
        userId: user.userId,
        action: 'UPDATE',
        targetType: 'DEAL',
        targetId: dealId,
        targetName: updated.title,
        changes,
      })
    }
    return updated
  }

  async updateDeadline(dealId: string, body: unknown, user: { userId: string; role: string; tenantId: string }) {
    const { tenantId, userId } = user
    if (!(await this.dealRepo.hasCardDeadline(tenantId))) {
      throw AppException.notFound(DealErrorCode.NOT_FOUND, 'Deal not found')
    }

    const deadline = DealDeadlineSchema.nullable().safeParse((body as { deadline?: unknown } | null)?.deadline)
    if (!deadline.success) throw AppException.badRequest(DealErrorCode.INVALID_DEADLINE, 'Invalid deal deadline')
    const deal = await this.dealRepo.findOne(dealId)
    const policy = await this.caslAbilityFactory.getPipelineVisibility(user)
    if (!deal || deal.tenantId !== tenantId || (policy && !policy.canRead(deal))) {
      throw AppException.notFound(DealErrorCode.NOT_FOUND, 'Deal not found')
    }
    if (deal.ownerId !== userId && deal.masterId !== userId) {
      throw AppException.forbidden(DealErrorCode.FORBIDDEN_DEADLINE, 'Only assignees can edit the deadline')
    }
    const previous = deal.deadline?.toISOString().slice(0, 10) ?? null
    if (previous === deadline.data) return deal

    const updated = await this.dealRepo
      .updateAssignedDeadline(tenantId, dealId, userId, deadline.data)
      .catch((error: unknown) => {
        if (error instanceof PrismaClientKnownRequestError && error.code === 'P2025') {
          throw AppException.forbidden(DealErrorCode.FORBIDDEN_DEADLINE, 'The deal assignment has changed')
        }
        throw error
      })
    await this.redisService.invalidateTenantCache(tenantId)
    await this.auditLogsService.logAction({
      tenantId,
      userId,
      action: 'UPDATE',
      targetType: 'DEAL',
      targetId: dealId,
      targetName: deal.title,
      changes: { deadline: { old: previous, new: deadline.data } },
    })
    return updated
  }

  async updateDealStage(
    dealId: string,
    tenantId: string,
    body: UpdateDealStageBodyType,
    user: { userId: string; role: string; tenantId: string },
  ) {
    const oldDeal = await this.dealRepo.findOne(dealId)
    if (!oldDeal) {
      throw AppException.notFound(DealErrorCode.NOT_FOUND, 'Deal not found')
    }

    const ability = await this.caslAbilityFactory.createForUser(user)
    const deal = subject('Deal', oldDeal)
    const policy = await this.caslAbilityFactory.getPipelineVisibility(user, ability)
    if (policy ? !policy.canRead(oldDeal) : ability.cannot('read', deal)) {
      throw AppException.notFound(DealErrorCode.NOT_FOUND, 'Deal not found')
    }
    if (ability.cannot('move', subject('Deal', policy?.assignmentSubject(oldDeal) ?? oldDeal))) {
      throw AppException.forbidden(DealErrorCode.FORBIDDEN_MOVE, 'You cannot move this deal')
    }

    const requestedTarget = await this.resolveStageTarget(tenantId, body, { required: true })
    const target = await this.dealRepo.resolveRoutedStage(tenantId, requestedTarget.stageId)
    if (!target) throw invalidStage('Invalid pipeline tunnel route')
    const claim = await this.resolveClaim(tenantId, oldDeal.stageId, target.stageId, user.userId)
    if (policy && !policy.canRead({ ...oldDeal, ...target, ...claim?.assignment })) {
      throw AppException.forbidden(DealErrorCode.FORBIDDEN_MOVE, 'You cannot move this deal to the selected stage')
    }
    const updated = await this.writeDealStage(async () => {
      try {
        return await this.dealRepo.updateStage(
          dealId,
          tenantId,
          requestedTarget,
          target,
          { stageId: oldDeal.stageId, ownerId: oldDeal.ownerId, masterId: oldDeal.masterId ?? null },
          claim,
        )
      } catch (error) {
        if (
          error instanceof DealStageRouteChangedError ||
          (error instanceof PrismaClientKnownRequestError && error.code === 'P2025')
        ) {
          throw AppException.conflict(DealErrorCode.STAGE_CHANGED, 'The deal stage changed. Refresh and try again.')
        }
        throw error
      }
    })
    await this.redisService.invalidateTenantCache(tenantId)

    const changes: AuditLogChanges = {
      stage: { old: oldDeal.stage, new: updated.stage },
      ...(claim && oldDeal.ownerId !== updated.ownerId && { ownerId: { old: oldDeal.ownerId, new: updated.ownerId } }),
      ...(claim &&
        oldDeal.masterId !== updated.masterId && { masterId: { old: oldDeal.masterId, new: updated.masterId } }),
    }
    if (oldDeal.stageId !== target.stageId) {
      changes.stageId = { old: oldDeal.stageId ?? oldDeal.stage, new: target.stageId }
      const finalStage = await this.dealRepo.findStageById(tenantId, updated.stageId ?? target.stageId)
      if (oldDeal.pipelineStage?.name && finalStage?.name) {
        changes.stageName = { old: oldDeal.pipelineStage.name, new: finalStage.name }
      }
    }
    await this.auditLogsService.logAction({
      tenantId,
      userId: user.userId,
      action: 'UPDATE',
      targetType: 'DEAL',
      targetId: dealId,
      targetName: updated.title,
      changes,
    })

    return updated
  }

  private async resolveClaim(tenantId: string, sourceStageId: string | null, targetStageId: string, actorId: string) {
    if (!sourceStageId || sourceStageId === targetStageId) return undefined
    if (!(await this.dealRepo.isFirstOpenStage(tenantId, sourceStageId))) return undefined

    const production = await this.dealRepo.findMasterPipeline(tenantId)
    if (production) {
      const [source, target] = await Promise.all([
        this.dealRepo.findStageById(tenantId, sourceStageId),
        this.dealRepo.findStageById(tenantId, targetStageId),
      ])
      if (!source || !target || source.pipelineId !== target.pipelineId || target.outboundTunnel) return undefined
      if (source.pipelineId === production.id) return { stageId: sourceStageId, assignment: { masterId: actorId } }
    }

    return { stageId: sourceStageId, assignment: { ownerId: actorId } }
  }

  // Resolves the body's stage (legacy DealStage value) or stageId (PipelineStage
  // of this tenant) into what a deal write stores. Without either the deal goes
  // into the first open stage, or 422 when a stage is required.
  private async resolveStageTarget(
    tenantId: string,
    body: { stage?: string | null; stageId?: string | null },
    { required }: { required: boolean },
  ): Promise<DealStageTarget & { name?: string }> {
    const hasStage = body.stage !== undefined && body.stage !== null
    const hasStageId = body.stageId !== undefined && body.stageId !== null

    if (hasStage && hasStageId) throw invalidStage('Pass either stage or stageId, not both')

    if (hasStageId) {
      const stage = typeof body.stageId === 'string' ? await this.dealRepo.findStageById(tenantId, body.stageId) : null
      if (!stage) throw invalidStage('Invalid stage')
      return { stageId: stage.id, stage: legacyDealStageFor(stage), name: stage.name }
    }

    if (hasStage) {
      if (!Object.values(DealStageConst).includes(body.stage as DealStageType)) throw invalidStage('Invalid stage')
      const stage = body.stage as DealStageType
      // The tenant may have deleted the default stage with this key.
      const found = await this.dealRepo.findStageByLegacyKey(tenantId, stage)
      if (!found) throw invalidStage('Invalid stage')
      return { stageId: found.id, stage, name: found.name }
    }

    if (required) throw invalidStage('Invalid stage')
    const first = await this.dealRepo.findFirstOpenStage(tenantId)
    return { stageId: first.id, stage: legacyDealStageFor(first) }
  }

  private async writeDealStage<T>(write: () => Promise<T>): Promise<T> {
    try {
      return await write()
    } catch (error) {
      if (isStageForeignKeyError(error)) throw invalidStage('Pipeline stage no longer exists')
      throw error
    }
  }

  async delete(dealId: string, tenantId: string, user: { userId: string; role: string; tenantId: string }) {
    const deal = await this.dealRepo.findOne(dealId)
    if (!deal) {
      throw AppException.notFound(DealErrorCode.NOT_FOUND, 'Deal not found')
    }

    const ability = await this.caslAbilityFactory.createForUser(user)
    const policy = await this.caslAbilityFactory.getPipelineVisibility(user, ability)
    if (
      (policy && !policy.canRead(deal)) ||
      ability.cannot('delete', subject('Deal', policy?.assignmentSubject(deal) ?? deal))
    ) {
      throw AppException.notFound(DealErrorCode.NOT_FOUND, 'Deal not found')
    }

    await this.dealRepo.softDelete(dealId)
    await this.redisService.invalidateTenantCache(tenantId)

    const changes: AuditLogChanges = {}
    for (const [key, val] of Object.entries(deal)) {
      if (['createdAt', 'updatedAt', 'deletedAt', 'id', 'tenantId', 'stageId'].includes(key)) continue
      changes[key] = { old: val, new: null }
    }
    await this.auditLogsService.logAction({
      tenantId,
      userId: user.userId,
      action: 'DELETE',
      targetType: 'DEAL',
      targetId: dealId,
      targetName: deal.title,
      changes,
    })

    return { message: 'Deal deleted successfully' }
  }

  // POST /deals/archive and /deals/unarchive. Same right as PATCH /deals/:id
  // (update:Deal); a role limited to its own deals (SALES_REP: ownerId
  // condition) changes only those. Ids that do not match are skipped silently.
  async setArchived(
    tenantId: string,
    dealIds: string[],
    archived: boolean,
    user: { userId: string; role: string; tenantId: string },
  ) {
    const ability = await this.caslAbilityFactory.createForUser(user)
    if (ability.cannot('update', 'Deal')) {
      throw new ForbiddenException('You do not have permission to update deals')
    }
    const policy = await this.caslAbilityFactory.getPipelineVisibility(user, ability)
    const filters: { ownerId?: string; visibility?: Prisma.DealWhereInput } = policy
      ? { visibility: policy.dealFilter }
      : {}
    if (ability.cannot('update', subject('Deal', { ownerId: 'other' } as any))) {
      filters.ownerId = user.userId
    }

    const ids = [...new Set(dealIds)]
    const { count } = archived
      ? await this.dealRepo.archiveMany(tenantId, ids, filters)
      : await this.dealRepo.unarchiveMany(tenantId, ids, filters)
    if (count === 0) return { updated: 0 }

    await this.redisService.invalidateTenantCache(tenantId)
    await this.auditLogsService.logAction({
      tenantId,
      userId: user.userId,
      action: 'UPDATE',
      targetType: 'DEAL',
      targetId: 'BULK',
      targetName: null,
      changes: {
        archived: { old: !archived, new: archived },
        dealCount: { old: null, new: count },
      },
    })

    return { updated: count }
  }

  async analyze(
    dealId: string,
    tenantId: string,
    userId: string,
    body: AnalyzeDealBodyType,
    user: { userId: string; role: string; tenantId: string },
  ): Promise<AnalyzeDealResType> {
    const deal = await this.dealRepo.findOne(dealId)
    if (!deal) {
      throw AppException.notFound(DealErrorCode.NOT_FOUND, 'Deal not found')
    }

    const ability = await this.caslAbilityFactory.createForUser(user)
    const policy = await this.caslAbilityFactory.getPipelineVisibility(user, ability)
    if (policy ? !policy.canRead(deal) : ability.cannot('read', subject('Deal', deal as any))) {
      throw AppException.notFound(DealErrorCode.NOT_FOUND, 'Deal not found')
    }

    if (!body || typeof body.meetingNote !== 'string') {
      throw AppException.unprocessable(DealErrorCode.MEETING_NOTE_REQUIRED, 'Missing meetingNote field')
    }

    const jobId = await this.aiService.enqueueAnalysis({
      dealId,
      tenantId,
      userId,
      meetingNote: body.meetingNote,
    })

    return { jobId }
  }

  // ─── SECURITY RULES FOR TASK OPERATIONS BASED ON DEAL PERMISSIONS ───

  // Only Admin/Manager may set or change a task's assignee, and the assignee
  // must belong to the same tenant as the task.
  private async assertAssigneeChangeAllowed(
    tenantId: string,
    assigneeId: string | null | undefined,
    user: { userId: string; role: string; tenantId: string },
  ) {
    if (assigneeId === undefined) return

    if (user.role !== ROLE.ADMIN && user.role !== ROLE.MANAGER) {
      throw AppException.forbidden(TaskErrorCode.FORBIDDEN_ASSIGN, 'Only Admin or Manager can assign tasks')
    }

    if (assigneeId !== null) {
      const assignee = await this.taskRepo.findAssigneeInTenant(tenantId, assigneeId)
      if (!assignee) {
        throw AppException.badRequest(TaskErrorCode.ASSIGNEE_NOT_FOUND, 'Assignee not found in this workspace')
      }
    }
  }

  async createTask(
    dealId: string,
    tenantId: string,
    data: CreateTaskBodyType,
    user: { userId: string; role: string; tenantId: string },
  ) {
    const deal = await this.dealRepo.findOne(dealId)
    if (!deal) throw AppException.notFound(DealErrorCode.NOT_FOUND, 'Deal not found')

    const ability = await this.caslAbilityFactory.createForUser(user)
    const policy = await this.caslAbilityFactory.getPipelineVisibility(user, ability)
    if (
      (policy && !policy.canRead(deal)) ||
      ability.cannot('update', subject('Deal', policy?.assignmentSubject(deal) ?? deal))
    ) {
      throw AppException.notFound(DealErrorCode.NOT_FOUND, 'Deal not found')
    }

    await this.assertAssigneeChangeAllowed(tenantId, data.assigneeId, user)

    const task = await this.taskRepo.create(dealId, tenantId, data)
    await this.redisService.invalidateTenantCache(tenantId)
    return task
  }

  async createTasksBulk(
    dealId: string,
    tenantId: string,
    tasks: CreateTaskBodyType[],
    user: { userId: string; role: string; tenantId: string },
  ) {
    const deal = await this.dealRepo.findOne(dealId)
    if (!deal) throw AppException.notFound(DealErrorCode.NOT_FOUND, 'Deal not found')

    const ability = await this.caslAbilityFactory.createForUser(user)
    const policy = await this.caslAbilityFactory.getPipelineVisibility(user, ability)
    if (
      (policy && !policy.canRead(deal)) ||
      ability.cannot('update', subject('Deal', policy?.assignmentSubject(deal) ?? deal))
    ) {
      throw AppException.notFound(DealErrorCode.NOT_FOUND, 'Deal not found')
    }

    const result = await this.taskRepo.createMany(dealId, tenantId, tasks)
    await this.redisService.invalidateTenantCache(tenantId)
    return result
  }

  async updateTask(
    dealId: string,
    tenantId: string,
    taskId: string,
    data: UpdateTaskBodyType,
    user: { userId: string; role: string; tenantId: string },
  ) {
    const deal = await this.dealRepo.findOne(dealId)
    if (!deal) throw AppException.notFound(DealErrorCode.NOT_FOUND, 'Deal not found')

    const ability = await this.caslAbilityFactory.createForUser(user)
    const policy = await this.caslAbilityFactory.getPipelineVisibility(user, ability)
    if (
      (policy && !policy.canRead(deal)) ||
      ability.cannot('update', subject('Deal', policy?.assignmentSubject(deal) ?? deal))
    ) {
      throw AppException.notFound(DealErrorCode.NOT_FOUND, 'Deal not found')
    }

    await this.assertAssigneeChangeAllowed(tenantId, data.assigneeId, user)

    const task = await this.taskRepo.update(dealId, taskId, data)
    await this.redisService.invalidateTenantCache(tenantId)
    return task
  }

  async deleteTask(
    dealId: string,
    tenantId: string,
    taskId: string,
    user: { userId: string; role: string; tenantId: string },
  ) {
    const deal = await this.dealRepo.findOne(dealId)
    if (!deal) throw AppException.notFound(DealErrorCode.NOT_FOUND, 'Deal not found')

    const ability = await this.caslAbilityFactory.createForUser(user)
    const policy = await this.caslAbilityFactory.getPipelineVisibility(user, ability)
    if (
      (policy && !policy.canRead(deal)) ||
      ability.cannot('update', subject('Deal', policy?.assignmentSubject(deal) ?? deal))
    ) {
      throw AppException.notFound(DealErrorCode.NOT_FOUND, 'Deal not found')
    }

    const result = await this.taskRepo.delete(dealId, taskId)
    await this.redisService.invalidateTenantCache(tenantId)
    return result
  }
}
