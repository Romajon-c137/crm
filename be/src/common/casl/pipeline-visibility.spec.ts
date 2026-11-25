import { defineAbility } from '@casl/ability'
import { pipelineVisibility } from './pipeline-visibility'

const stages = [
  { id: 'lead', pipelineId: 'sales', kind: 'OPEN', legacyKey: 'PROSPECT' },
  { id: 'quote', pipelineId: 'sales', kind: 'OPEN', legacyKey: 'QUALIFIED' },
  { id: 'new-order', pipelineId: 'production', kind: 'OPEN', legacyKey: null },
  { id: 'cutting', pipelineId: 'production', kind: 'OPEN', legacyKey: null },
]
const ability = defineAbility((can) => can('read', 'Deal', { ownerId: 'worker' }))
const deal = (stageId: string, ownerId = 'another') => ({ stageId, stage: 'PROSPECT', ownerId })

describe('role visibility by pipeline and stage', () => {
  it('keeps a denied pipeline hidden even if one of its stages is explicitly allowed', () => {
    const policy = pipelineVisibility({ 'pipeline:sales': 'NONE', 'stage:lead': 'ALL' }, stages, ability, 'worker')

    expect(policy.pipelineVisible('sales')).toBe(false)
    expect(policy.stageVisible('lead')).toBe(false)
    expect(policy.canRead(deal('lead', 'worker'))).toBe(false)
    expect(policy.canRead({ ...deal('lead', 'worker'), stageId: null })).toBe(false)
  })

  it('keeps cards visible without granting access to the detail page', () => {
    const policy = pipelineVisibility({ 'pipeline:production': 'ALL', 'preview:pipeline:production': true, 'preview:stage:quote': true }, stages, ability, 'worker')

    expect(policy.pipelineVisible('production')).toBe(true)
    expect(policy.stageVisible('new-order')).toBe(true)
    expect(policy.canRead(deal('new-order'))).toBe(true)
    expect(policy.canOpen(deal('new-order', 'worker'))).toBe(false)
    expect(policy.canOpen(deal('quote', 'worker'))).toBe(false)
    expect(policy.dealFilter.OR).toContainEqual({ stageId: 'cutting' })
  })

  it('gives both assignees access across stages only within a visible pipeline', () => {
    const rules = { 'pipeline:sales': 'NONE', 'pipeline:production': 'OWN', 'stage:cutting': 'NONE' }
    const policy = pipelineVisibility(rules, stages, ability, 'worker', true)

    expect(policy.canRead(deal('cutting', 'worker'))).toBe(true)
    expect(policy.canRead({ ...deal('cutting'), masterId: 'worker' })).toBe(true)
    expect(policy.canRead(deal('cutting'))).toBe(false)
    expect(policy.canRead({ ...deal('lead'), masterId: 'worker' })).toBe(false)
    expect(pipelineVisibility(rules, stages, ability, 'worker').canRead({ ...deal('cutting'), masterId: 'worker' })).toBe(false)
  })

  it('inherits the pipeline scope and shares the initial stage until overridden', () => {
    const policy = pipelineVisibility({ 'pipeline:production': 'OWN', 'stage:quote': 'NONE' }, stages, ability, 'worker')

    expect(policy.canRead(deal('new-order'))).toBe(true)
    expect(policy.canRead(deal('cutting'))).toBe(false)
    expect(policy.canRead(deal('cutting', 'worker'))).toBe(true)
    expect(policy.stageVisible('quote')).toBe(false)
    expect(policy.dealFilter.OR).toContainEqual({ stageId: 'cutting', ownerId: 'worker' })
  })
})
