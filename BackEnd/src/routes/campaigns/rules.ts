import { createHash } from 'node:crypto'
import { z } from 'zod'
export const day = 86400000
export const phoneSchema = z.string().regex(/^[1-9]\d{7,14}$/)
const extraRecipient = z.object({
  id: z.string().min(1).max(100).optional(),
  name: z.string().trim().min(1).max(160),
  phone: phoneSchema,
})
export type ExtraRecipient = z.infer<typeof extraRecipient>

// Snapshot IDs are empty when the corresponding CRM entity does not exist.
export function extraFromRows(
  rows: { dealId: string; contactId: string; name: string; phone: string }[],
): ExtraRecipient[] {
  return rows
    .filter((r) => !r.dealId)
    .map((r) => ({ ...(r.contactId ? { id: r.contactId } : {}), name: r.name, phone: r.phone }))
}

export const previewSchema = z.object({
  extra: z.array(extraRecipient).max(10000).default([]),
  stageIds: z.array(z.string().min(1).max(100)).max(300),
  text: z.string().max(4096),
})
export const draftSchema = previewSchema
  .extend({
    name: z.string().trim().min(1).max(160),
    channelId: z.string().max(150),
    excludedPhones: z.array(phoneSchema).max(10000),
    phones: z.array(phoneSchema).max(10000),
    minSeconds: z.number().int().min(10).max(86400),
    maxSeconds: z.number().int().max(86400),
    startHour: z.number().int().min(0).max(23),
    endHour: z.number().int().min(1).max(24),
    days: z.array(z.number().int().min(1).max(7)).min(1).max(7),
    scheduledAt: z.iso.datetime({ offset: true }).nullable(),
  })
  .refine((x) => x.minSeconds <= x.maxSeconds && x.startHour < x.endHour)
export function render(text: string, values: Record<string, string>) {
  let invalid = false
  const result = text
    .replace(/\{\{([^{}]+)\}\}/g, (_, key: string) => {
      const value = Object.prototype.hasOwnProperty.call(values, key.trim()) ? values[key.trim()] : null
      if (!value?.trim()) invalid = true
      return value ?? ''
    })
    .trim()
  return invalid || !result || result.length > 4096 || /\{\{|\}\}/.test(text.replace(/\{\{[^{}]+\}\}/g, ''))
    ? null
    : result
}
export function windowOpen(rule: { days: number[]; startHour: number; endHour: number }, now = new Date()) {
  const local = new Date(now.getTime() + 6 * 3600000)
  return (
    rule.days.includes(local.getUTCDay() || 7) &&
    local.getUTCHours() >= rule.startHour &&
    local.getUTCHours() < rule.endHour
  )
}
export function block(attempts: Date[], now = Date.now()) {
  if (attempts.some((d) => now - d.getTime() < day)) return 'Уже отправили рассылку за последние 24 часа'
  return attempts.filter((d) => now - d.getTime() < 7 * day).length >= 2 ? 'Уже две рассылки за 7 дней' : null
}
export function optOut(text: string) {
  return /^(?:стоп|stop|отписаться|отпишите|не пишите|не присылайте|отписка|unsubscribe)(?:$|[\s.,!?])/iu.test(
    text.trim(),
  )
}

export function eligibility(excluded: boolean, attempts: Date[], valid: boolean) {
  if (excluded) return 'Отписка или исключение'
  return block(attempts) ?? (!valid ? 'Проверьте переменные и длину текста' : null)
}

export function scheduleTime(value: string | undefined, now = Date.now()) {
  if (!value) return null
  const date = new Date(value)
  return date.getTime() > now ? date : null
}

export function campaignRevision(
  campaign: { status: string; scheduledAt: Date | null },
  rows: { id: string; reason: string | null }[],
) {
  const snapshot =
    campaign.status === 'scheduled'
      ? rows.map(({ id }) => id).sort()
      : rows.map(({ id, reason }) => JSON.stringify([id, reason])).sort()
  return createHash('sha256')
    .update(JSON.stringify([campaign.status, campaign.scheduledAt, snapshot]))
    .digest('hex')
}
