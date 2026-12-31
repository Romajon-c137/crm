import { z } from 'zod'
import type { Prisma } from '../../../generated/prisma-client/client'
import { AppException, DealErrorCode } from 'src/common/errors'
import { fieldInput, validFieldValue } from './deal-fields.model'

export const creationSection = 'crm:deal-creation'
export const creationKeys = z.array(z.string().min(1).max(100)).refine((keys) => new Set(keys).size === keys.length)
export const builtins = ['title', 'ownerId', 'value', 'deadline', 'closeDate', 'note']
type Actor = { tenantId: string; userId: string; role: string }
type DB = Prisma.TransactionClient

export async function creationSelection(tx: DB, tenantId: string) {
  const row = await tx.workspaceSetting.findUnique({
    where: { tenantId_section: { tenantId, section: creationSection } },
  })
  return creationKeys.parse(row?.value ?? [])
}

export async function creationForm(tx: DB, user: Actor, stageId: string) {
  const { tenantId } = user
  const keys = await creationSelection(tx, tenantId)
  const standard = keys.filter((key) => builtins.includes(key))
  const ids = keys.filter((key) => !builtins.includes(key))
  if (!ids.length) return { standard, fields: [] }
  const stage = await tx.pipelineStage.findFirst({ where: { id: stageId, tenantId }, select: { pipelineId: true } })
  const member = await tx.user.findFirst({
    where: { id: user.userId, tenantId, deletedAt: null },
    select: { role: { select: { id: true, name: true } } },
  })
  if (!stage || !member || member.role.name !== user.role)
    throw AppException.forbidden(DealErrorCode.FIELD_FORBIDDEN, 'Deal field access denied')
  const rows = await tx.dealField.findMany({ where: { tenantId, id: { in: ids } }, orderBy: { id: 'asc' } })
  const fields = rows
    .map((row) => ({ id: row.id, ...fieldInput.parse(row.config) }))
    .filter(
      (f) =>
        !f.archived &&
        (!f.roles.length || f.roles.includes(member.role.id)) &&
        (!f.pipelines.length || f.pipelines.includes(stage.pipelineId)),
    )
    .sort((a, b) => a.order - b.order)
  return { standard, fields }
}

export async function saveCreationValues(
  tx: DB,
  user: Actor,
  stageId: string,
  dealId: string,
  values: Record<string, unknown>,
) {
  const { fields } = await creationForm(tx, user, stageId)
  for (const [fieldId, value] of Object.entries(values)) {
    const field = fields.find((f) => f.id === fieldId)
    if (!field || !validFieldValue(field, value))
      throw AppException.badRequest(DealErrorCode.FIELD_INVALID, 'Invalid deal field')
    await tx.dealFieldValue.create({ data: { tenantId: user.tenantId, dealId, fieldId, value } })
  }
}
