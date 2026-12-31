import { BadRequestException, Injectable } from '@nestjs/common'
import { createHash } from 'node:crypto'
import { z } from 'zod'
import { PrismaService } from 'src/common/services/prisma.service'

// USD list prices for +996, effective 2026-10-01. Store ten-thousandths of USD.
const rates = { marketing: 0.0604, utility: 0.0077, authentication: 0.0077, service: 0.0077 }
const usdToKgs = 87.5
const freeTier = 1000
const section = 'meta-whatsapp-budget'
export const budgetSchema = z.object({ budget: z.number().int().min(1).max(1_000_000_000).nullable() }).strict()

// Kyrgyzstan is UTC+6 all year. Do not rely on the application host timezone.
export function billingPeriod(month: string | undefined, now: Date) {
  const local = new Date(now.getTime() + 6 * 3600000).toISOString()
  const currentMonth = local.slice(0, 7)
  month = month ?? currentMonth
  if (typeof month !== 'string' || !/^20\d\d-(0[1-9]|1[0-2])$/.test(month) || month > currentMonth)
    throw new BadRequestException()
  const [y, m] = month.split('-').map(Number)
  return {
    month,
    currentMonth,
    start: new Date(Date.UTC(y, m - 1, 1, -6)),
    end: new Date(Date.UTC(y, m, 1, -6)),
    today: new Date(local.slice(0, 10) + 'T00:00:00+06:00'),
  }
}
const pricing = z.object({
  category: z.string().optional(),
  type: z.string().optional(),
  subtype: z.string().optional(),
  billable: z.boolean().optional(),
})
type Status = { id: string; status: string; [field: string]: unknown }
export function charge(s: Status) {
  if (s.status !== 'delivered') return null
  const parsed = pricing.safeParse(s.pricing)
  const p = parsed.success ? parsed.data : null
  if (p?.billable === false || p?.type === 'free_entry_point' || p?.type === 'free_customer_service') {
    return { units: 0, free: p.category === 'service' && p.subtype === 'free_tier' }
  }
  const kg = typeof s.recipient_id === 'string' && /^\+?996\d{9}$/.test(s.recipient_id)
  const category = p?.category
  if (!kg || !(p?.billable === true || p?.type === 'regular') || !Object.prototype.hasOwnProperty.call(rates, category))
    return { units: null, free: false }
  return { units: Math.round(rates[category as keyof typeof rates] * 10000), free: false }
}

export async function recordStatus(db: PrismaService, tenantId: string, phoneNumberId: string, s: Status) {
  if (!['sent', 'delivered'].includes(s.status)) return
  const key = createHash('sha256').update(s.id).digest('hex')
  const when =
    typeof s.timestamp === 'string' && /^\d{10}$/.test(s.timestamp) ? new Date(Number(s.timestamp) * 1000) : new Date()
  const delivery = charge(s)
  // A delivered event can arrive before sent. Retries must not move a charge to another month.
  if (!delivery) {
    await db.$executeRaw`INSERT INTO "MetaWhatsappCost" ("tenantId","phoneNumberId","messageKey","sentAt")
 VALUES (${tenantId},${phoneNumberId},${key},${when})
 ON CONFLICT ("tenantId","phoneNumberId","messageKey") DO UPDATE SET "sentAt"=EXCLUDED."sentAt"
 WHERE "MetaWhatsappCost"."sentAt" IS NULL`
    return
  }
  await db.$executeRaw`INSERT INTO "MetaWhatsappCost" ("tenantId","phoneNumberId","messageKey","deliveredAt",units,"freeTier")
 VALUES (${tenantId},${phoneNumberId},${key},${when},${delivery.units},${delivery.free})
 ON CONFLICT ("tenantId","phoneNumberId","messageKey") DO UPDATE SET
 "deliveredAt"=coalesce("MetaWhatsappCost"."deliveredAt",EXCLUDED."deliveredAt"),
 units=EXCLUDED.units,"freeTier"=EXCLUDED."freeTier"
 WHERE "MetaWhatsappCost"."deliveredAt" IS NULL OR ("MetaWhatsappCost".units IS NULL AND EXCLUDED.units IS NOT NULL)`
}

function empty() {
  return { sent: 0, delivered: 0, today: 0, units: 0, unknown: 0, free: 0 }
}
type Stats = ReturnType<typeof empty>
type Row = Stats & { phoneNumberId: string; authorId: string | null }
function add(group: Stats, row: Row) {
  for (const k of Object.keys(group) as (keyof Stats)[]) group[k] += Number(row[k])
}
function summary({ sent, delivered, today, units, unknown }: Stats) {
  const soms = (n: number) => Math.round((n * usdToKgs) / 100) / 100
  return { sent, delivered, unknown, today: soms(today), cost: soms(units) }
}
@Injectable()
export class MetaBilling {
  constructor(private readonly db: PrismaService) {}
  async save(tenantId: string, value: z.infer<typeof budgetSchema>) {
    await this.db.workspaceSetting.upsert({
      where: { tenantId_section: { tenantId, section } },
      create: { tenantId, section, value },
      update: { value, version: { increment: 1 } },
    })
    return value
  }
  async report(tenantId: string, requested?: string, now = new Date()) {
    const { month, currentMonth, start, end, today } = billingPeriod(requested, now)
    const [budget, phones, rows] = await Promise.all([
      this.db.workspaceSetting.findUnique({
        where: { tenantId_section: { tenantId, section } },
        select: { value: true },
      }),
      this.db.metaWhatsappConnection.findMany({
        where: { tenantId },
        select: { phoneNumberId: true, displayPhone: true },
        orderBy: { createdAt: 'asc' },
      }),
      this.db.$queryRaw<Row[]>`WITH events AS (
 SELECT "phoneNumberId","authorId","deliveredAt",units,"freeTier",
 coalesce("sentAt","deliveredAt") >= ${start} AND coalesce("sentAt","deliveredAt") < ${end} AS sent,
 "deliveredAt" >= ${start} AND "deliveredAt" < ${end} AS delivered
 FROM "MetaWhatsappCost" WHERE "tenantId"=${tenantId}
 AND (("sentAt">=${start} AND "sentAt"<${end}) OR ("deliveredAt">=${start} AND "deliveredAt"<${end})))
 SELECT "phoneNumberId","authorId",count(*) FILTER(WHERE sent)::int AS sent,
 count(*) FILTER(WHERE delivered)::int AS delivered,
 count(*) FILTER(WHERE delivered AND units IS NULL)::int AS unknown,
 count(*) FILTER(WHERE delivered AND "freeTier")::int AS free,
 coalesce(sum(units) FILTER(WHERE delivered),0)::float8 AS units,
 coalesce(sum(units) FILTER(WHERE delivered AND "deliveredAt">=${today} AND "deliveredAt"<${new Date(today.getTime() + 86400000)}),0)::float8 AS today
 FROM events GROUP BY "phoneNumberId","authorId" ORDER BY "phoneNumberId","authorId"`,
    ])
    const labels = new Map(phones.map((p) => [p.phoneNumberId, p.displayPhone]))
    const numbers = new Map(phones.map((p) => [p.phoneNumberId, empty()]))
    const managers = new Map<string | null, Stats>()
    const total = empty()
    for (const row of rows) {
      const number = numbers.get(row.phoneNumberId) ?? empty()
      const manager = managers.get(row.authorId) ?? empty()
      add(total, row)
      add(number, row)
      add(manager, row)
      numbers.set(row.phoneNumberId, number)
      managers.set(row.authorId, manager)
    }
    const ids = [...managers.keys()].filter((v): v is string => !!v)
    const users = ids.length
      ? await this.db.user.findMany({
          where: { tenantId, deletedAt: null, id: { in: ids } },
          select: { id: true, name: true },
        })
      : []
    const names = new Map(users.map((u) => [u.id, u.name]))
    return {
      month,
      currentMonth,
      budget: budgetSchema.safeParse(budget?.value).data?.budget ?? null,
      rates,
      usdToKgs,
      freeTier,
      totals: summary(total),
      numbers: [...numbers].map(([id, value]) => ({
        id,
        label: labels.get(id) ?? 'ID …' + id.slice(-6),
        freeRemaining: Math.max(0, freeTier - value.free),
        ...summary(value),
      })),
      managers: [...managers].map(([id, value]) => ({ label: names.get(id) ?? null, ...summary(value) })),
    }
  }
}
