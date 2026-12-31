import { z } from 'zod'
import type { Prisma } from '../../../generated/prisma-client/client'
const name = z.string().trim().min(1).max(100)
const unique = (a: string[]) => new Set(a).size === a.length
const person = z.string().min(1).max(128)
const group = z
  .strictObject({ name, leader: person, members: z.array(person).min(1).max(500) })
  .refine((g) => g.members.includes(g.leader))
const team = z
  .strictObject({
    teams: z.array(group).max(100),
    phone: z.string(),
    wazzup: z.string(),
    telegram: z.string().optional(),
  })
  .refine(
    (v) =>
      unique(v.teams.map((g) => g.name.toLowerCase())) &&
      unique(v.teams.flatMap((g) => g.members)) &&
      [v.phone, v.wazzup, v.telegram].every((k) => !k || v.teams.some((g) => g.name === k)),
  )
const hours = {
  start: z.int().min(0).max(23),
  end: z.int().min(1).max(24),
  days: z
    .array(z.int().min(1).max(7))
    .min(1)
    .max(7)
    .refine((v) => new Set(v).size === v.length),
}
const company = z
  .strictObject({ ...hours, currency: z.enum(['KGS', 'USD', 'EUR', 'RUB', 'KZT', 'UZS']) })
  .refine((v) => v.end > v.start)
const marketing = z
  .strictObject({
    ...hours,
    min: z.int().min(10).max(86400),
    max: z.int().min(10).max(86400),
    templates: z.array(z.strictObject({ name, text: z.string().trim().min(1).max(4096) })).max(20),
  })
  .refine((v) => v.end > v.start && v.max >= v.min && unique(v.templates.map((t) => t.name.toLowerCase())))
const ai = z.strictObject({ instructions: z.string().trim().max(1500), calls: z.boolean(), meetings: z.boolean() })
const limit = z.int().min(0).max(100000000)
const limits = z.strictObject({ seats: limit, contacts: limit, deals: limit })
const automation = z.strictObject({
  rules: z
    .array(z.strictObject({ event: person, title: z.string().trim().min(1).max(150), hours: z.int().min(1).max(8760) }))
    .max(20),
})
const payments = z
  .strictObject({
    items: z
      .array(
        z.strictObject({
          date: z.iso.date(),
          amount: z.number().positive().max(1e10),
          currency: z.enum(['KGS', 'USD', 'EUR', 'RUB', 'KZT', 'UZS']),
          reference: name,
        }),
      )
      .max(250),
  })
  .refine((v) => unique(v.items.map((i) => i.reference)))
const version = z.int().nonnegative()
export const settingsInput = z.discriminatedUnion('section', [
  z.strictObject({ section: z.literal('payments'), version, value: payments }),
  z.strictObject({ section: z.literal('team'), version, value: team }),
  z.strictObject({ section: z.literal('company'), version, value: company }),
  z.strictObject({ section: z.literal('marketing'), version, value: marketing }),
  z.strictObject({ section: z.literal('ai'), version, value: ai }),
  z.strictObject({ section: z.literal('limits'), version, value: limits }),
  z.strictObject({ section: z.literal('automation'), version, value: automation }),
])
export type Preference = z.infer<typeof settingsInput>
type Reader = Pick<Prisma.TransactionClient, '$queryRaw'>
export async function preference<K extends Preference['section']>(db: Reader, tenantId: string, section: K) {
  const [row] = await db.$queryRaw<
    { value: Extract<Preference, { section: K }>['value'] }[]
  >`SELECT value FROM "WorkspaceSetting" WHERE "tenantId"=${tenantId} AND section=${section}`
  return row?.value
}
export function cycleMember(ids: string[], last: string | null) {
  return ids.length ? ids[(ids.indexOf(last ?? '') + 1) % ids.length] : undefined
}
export function matchesRule(event: string, kind: 'new' | 'stage', stage: string | null) {
  return kind === 'new' ? event === 'new' : event === stage
}
export async function autoTasks(
  tx: Prisma.TransactionClient,
  deal: { id: string; tenantId: string; ownerId: string; stageId: string | null },
  kind: 'new' | 'stage',
) {
  const rules = (await preference(tx, deal.tenantId, 'automation'))?.rules ?? []
  const data = rules
    .filter((r) => matchesRule(r.event, kind, deal.stageId))
    .map((r) => ({
      tenantId: deal.tenantId,
      dealId: deal.id,
      assigneeId: deal.ownerId,
      title: r.title,
      dueDate: new Date(Date.now() + 3600000 * r.hours),
    }))
  if (data.length) await tx.task.createMany({ data })
}
