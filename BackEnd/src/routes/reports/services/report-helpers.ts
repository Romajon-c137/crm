import type { PipelineStage } from '../../../../generated/prisma-client/client'

// The stage a deal is in, read from Deal.stageId only. Deal.stage is no
// fallback: the dual write stores PROSPECT for every custom stage, so those
// deals would silently land in the first stage. A deal without stageId (or with
// a stage the tenant does not have) gets no stage and is left out of every
// stage-based figure.
export function stageResolver<S extends Pick<PipelineStage, 'id'>>(stages: S[]) {
  const byId = new Map(stages.map((stage) => [stage.id, stage]))
  return (deal: { stageId: string | null }) => (deal.stageId ? byId.get(deal.stageId) : undefined)
}

// value × probability%. Written as value × (probability / 100), not
// value × probability / 100: 10/100, 30/100, 60/100 are the same doubles as
// the 0.1/0.3/0.6 factors used before, so the default stages forecast the
// exact same numbers.
export function weightedValue(value: unknown, probability: number) {
  return Number(value) * (probability / 100)
}

export function reportMonths(start: Date, end: Date) {
  const months: { label: string; year: number; month: number }[] = []
  if (start > end) return months
  const cursor = new Date(start)
  cursor.setDate(1)
  cursor.setHours(0, 0, 0, 0)
  while (cursor <= end) {
    const month = cursor.getMonth() + 1
    months.push({ label: 'T' + month, year: cursor.getFullYear(), month })
    cursor.setMonth(month, 1)
  }
  return months
}

function reportDate(value: string, endOfDay = false) {
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value)
  return new Date(dateOnly ? value + (endOfDay ? 'T23:59:59.999' : 'T00:00:00') : value)
}

export function parseDates(startDateStr?: string, endDateStr?: string) {
  const now = new Date()
  let start = new Date(now.getFullYear(), 0, 1) // default Jan 1st of current year
  let end = new Date(now)

  if (startDateStr) {
    const parsed = reportDate(startDateStr)
    if (!isNaN(parsed.getTime())) start = parsed
  }
  if (endDateStr) {
    const parsed = reportDate(endDateStr, true)
    if (!isNaN(parsed.getTime())) end = parsed
  }
  return { start, end }
}
