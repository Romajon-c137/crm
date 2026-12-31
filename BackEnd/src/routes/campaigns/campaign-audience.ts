import type { Campaign, CampaignRecipient, Prisma } from '../../../generated/prisma-client/client'
import { audience } from './audience'
import { render, extraFromRows } from './rules'

// Only recheck the saved recipients. A new deal can never expand a confirmed audience.
export async function reviewAudience(
  db: Prisma.TransactionClient,
  c: Campaign,
  userId: string,
  rows: CampaignRecipient[],
) {
  if (!rows.length) return []
  const current = await audience(
    db,
    c.tenantId,
    userId,
    c.stageIds,
    c.text,
    rows.map((r) => r.dealId).filter(Boolean),
    extraFromRows(rows),
  )
  const bySource = new Map(current.map((r) => [r.dealId || r.phone, r]))
  const excluded = new Set(c.excludedPhones)
  return rows.map((r) => {
    const now = bySource.get(r.dealId || r.phone)
    const reason = excluded.has(r.phone)
      ? 'Исключён вручную'
      : !now ||
          now.phone !== r.phone || now.dealId !== r.dealId ||
          now.contactId !== r.contactId ||
          now.stage !== r.stage ||
          render(c.text, now.values) !== render(c.text, r.values as Record<string, string>)
        ? 'Данные сделки изменились'
        : now.reason
    return { ...r, reason, status: reason ? 'skipped' : 'queued' }
  })
}

export async function persistAudience(
  db: Prisma.TransactionClient,
  campaign: Campaign,
  rows: Awaited<ReturnType<typeof reviewAudience>>,
) {
  const groups = new Map<string, string[]>()
  for (const row of rows) {
    const reason = row.reason ?? ''
    const group = groups.get(reason)
    if (group) group.push(row.id)
    else groups.set(reason, [row.id])
  }
  for (const [reason, ids] of groups) {
    await db.campaignRecipient.updateMany({
      where: { tenantId: campaign.tenantId, campaignId: campaign.id, id: { in: ids } },
      data: { status: reason ? 'skipped' : 'queued', reason: reason || null },
    })
  }
}
