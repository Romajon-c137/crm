export function isDealOverdue(
  deal: { deadline?: string | null; stage: string },
  today: string,
) {
  return !!deal.deadline && deal.deadline < today &&
    deal.stage !== "CLOSED_WON" && deal.stage !== "CLOSED_LOST";
}
