import { autoTasks } from '../tenants/preferences'
import { ConflictException } from '@nestjs/common'
import type { Prisma } from '../../../generated/prisma-client/client'
import { intakeOwner, intakeTarget } from 'src/common/pipeline-stages/intake'
import type { verifyEvent } from './protocol'

export async function recordLiveCall(
  tx: Prisma.TransactionClient,
  tenantId: string,
  connectionId: string,
  event: ReturnType<typeof verifyEvent>,
) {
  const digits = event.phone.replace(/^\+/, '')
  const local = digits.replace(/^(996|0)([0-9]{9})$/, '$2')
  const variants = local.length === 9 ? [local, '0' + local, '996' + local] : [digits]
  // Wazzup takes this same lock before matching or inserting a contact.
  if (event.direction === 'inbound') {
    await tx.$queryRaw`SELECT id FROM "Tenant" WHERE id = ${tenantId} FOR NO KEY UPDATE`
  }
  const contacts = await tx.$queryRaw<{ id: string; name: string; deleted: boolean }[]>`
    SELECT id,name,"deletedAt" IS NOT NULL AS deleted FROM "Contact"
    WHERE "tenantId"=${tenantId} AND regexp_replace(phone,'[^0-9]','','g') = ANY(${variants}::text[])
    ORDER BY "deletedAt" NULLS FIRST LIMIT 2`
  const active = contacts.filter((c) => !c.deleted)
  let match = active.length === 1 ? { id: active[0].id, name: active[0].name } : null
  if (!contacts.length && event.direction === 'inbound') {
    const target = await intakeTarget(tx, tenantId, 'phone', connectionId)
    if (
      target &&
      !(await tx.telephonyEvent.findFirst({
        where: { tenantId, connectionId, callId: event.callId },
        select: { eventId: true },
      }))
    ) {
      const phone = '+' + (local.length === 9 ? '996' + local : digits)
      const owner = await intakeOwner(tx, tenantId, 'phone')
      match = await tx.contact.create({
        data: { tenantId, ownerId: owner.id, name: phone, phone },
        select: { id: true, name: true },
      })
      const created = await tx.deal.create({
        data: { tenantId, contactId: match.id, ownerId: owner.id, title: phone, ...target },
        select: { id: true },
      })
      await autoTasks(tx, { id: created.id, tenantId, ownerId: owner.id, stageId: target.stageId }, 'new')
    }
  }
  const identity = { tenantId, connectionId, eventId: event.eventId }
  const stored = await tx.telephonyEvent.upsert({
    where: { tenantId_connectionId_eventId: identity },
    update: {},
    create: { ...event, ...identity, at: new Date(event.at), contactId: match?.id },
  })
  if (
    stored.callId !== event.callId ||
    stored.phone !== event.phone ||
    stored.phase !== event.phase ||
    stored.direction !== event.direction ||
    stored.at.getTime() !== Date.parse(event.at) ||
    stored.extension !== (event.extension ?? null)
  )
    throw new ConflictException()
  return match?.id === stored.contactId ? match : null
}
