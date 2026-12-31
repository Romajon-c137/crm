import type { MongoAbility } from '@casl/ability'
import { subject } from '@casl/ability'
import type { Prisma } from '../../../generated/prisma-client/client'

type Scope = 'ALL' | 'OWN' | 'NONE' | 'VIEW'

interface Stage {
  id: string
  pipelineId: string
  kind: string
  legacyKey: string | null
}

export interface DealLocation {
  stageId: string | null
  stage: string
  ownerId: string
  masterId?: string | null
}

export function pipelineVisibility(
  rules: Record<string, unknown>,
  stages: Stage[],
  ability: MongoAbility,
  userId: string,
  masterEnabled = false,
) {
  const stageById = new Map(stages.map((stage) => [stage.id, stage]))
  const stageByLegacyKey = new Map(stages.filter((stage) => stage.legacyKey).map((stage) => [stage.legacyKey, stage]))
  const firstOpen = new Map<string, string>()
  for (const stage of stages) {
    if (stage.kind === 'OPEN' && !firstOpen.has(stage.pipelineId)) firstOpen.set(stage.pipelineId, stage.id)
  }
  const defaultScope: Scope = ability.cannot('read', 'Deal')
    ? 'NONE'
    : ability.can('read', subject('Deal', { ownerId: '' }))
      ? 'ALL'
      : 'OWN'

  const configuredScope = (key: string): Scope | undefined => {
    const value = rules[key]
    return value === 'ALL' || value === 'OWN' || value === 'NONE' || value === 'VIEW' ? value : undefined
  }
  const pipelineScope = (id: string) => configuredScope(`pipeline:${id}`) ?? defaultScope
  const stageScope = ({ id, pipelineId }: Stage) => {
    const inherited = pipelineScope(pipelineId)
    return inherited === 'NONE'
      ? inherited
      : (configuredScope(`stage:${id}`) ??
          (inherited === 'OWN' && firstOpen.get(pipelineId) === id ? 'ALL' : inherited))
  }

  const scopeStage = (deal: DealLocation) =>
    deal.stageId ? stageById.get(deal.stageId) : stageByLegacyKey.get(deal.stage)
  const previewOnly = ({ id, pipelineId }: Stage) =>
    rules[`preview:stage:${id}`] ??
    (rules[`stage:${id}`] === 'VIEW' ||
      (rules[`preview:pipeline:${pipelineId}`] ?? rules[`pipeline:${pipelineId}`] === 'VIEW'))

  const canRead = (deal: DealLocation) => {
    const stage = scopeStage(deal)
    if (!stage || pipelineScope(stage.pipelineId) === 'NONE') return false
    if (masterEnabled && (deal.ownerId === userId || deal.masterId === userId)) return true
    const scope = stageScope(stage)
    return scope === 'ALL' || scope === 'VIEW' || (scope === 'OWN' && deal.ownerId === userId)
  }

  const dealFilter: Prisma.DealWhereInput = {
    OR: stages.flatMap((stage): Prisma.DealWhereInput[] => {
      if (pipelineScope(stage.pipelineId) === 'NONE') return []
      const scope = stageScope(stage)
      const location: Prisma.DealWhereInput = stage.legacyKey
        ? { OR: [{ stageId: stage.id }, { stageId: null, stage: stage.legacyKey as Prisma.DealWhereInput['stage'] }] }
        : { stageId: stage.id }
      if (scope === 'ALL' || scope === 'VIEW') return [location]
      if (masterEnabled) return [{ AND: [location, { OR: [{ ownerId: userId }, { masterId: userId }] }] }]
      return scope === 'OWN' ? [{ ...location, ownerId: userId }] : []
    }),
  }

  return {
    dealFilter,
    assignmentSubject: <T extends DealLocation>(deal: T): T =>
      masterEnabled && deal.masterId === userId ? { ...deal, ownerId: userId } : deal,
    pipelineVisible: (id: string) => pipelineScope(id) !== 'NONE',
    stageVisible: (id: string) => {
      const stage = stageById.get(id)
      return !!stage && stageScope(stage) !== 'NONE'
    },
    canRead,
    canOpen: (deal: DealLocation) => {
      const stage = scopeStage(deal)
      return !!stage && canRead(deal) && previewOnly(stage) !== true
    },
  }
}
