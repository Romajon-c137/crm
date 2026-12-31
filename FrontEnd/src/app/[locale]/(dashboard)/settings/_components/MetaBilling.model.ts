export function budgetLevel(cost: number, budget: number | null) {
  if (!budget || cost < budget * .8) return null;
  return cost >= budget ? "reached" : "near";
}

export function parseBudget(value: string) {
  const digits = value.trim();
  if (!digits) return null;
  const amount = Number(digits);
  return /^\d+$/.test(digits) && amount >= 1 && amount <= 1_000_000_000
    ? amount : undefined;
}

export function messageCost(count: number, usd: number, exchange: number, free = 0) {
  return Math.round(Math.max(0, count - free) * usd * exchange * 100) / 100;
}

export function freeReplies(category: string, monthly: number, remaining?: number) {
  return category === "service" ? remaining ?? monthly : 0;
}
