// @ts-check

/**
 * What is left of the budget for each day left in the month, today included. Null when there is no honest figure.
 * @param {{ budget: number, expense: number, month?: string, now?: Date }} input `month` is YYYY-MM
 * @returns {number|null}
 */
export function dailyAllowance({ budget, expense, month, now = new Date() }) {
  const current = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  if (month !== current || !(budget > 0)) return null;
  const daysLeft = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate() - now.getDate() + 1;
  const perDay = (budget - expense) / daysLeft;
  if (perDay < 1) return null;
  // Three figures are enough for an "about", and rounding down keeps the total inside the budget.
  const step = Math.max(1, 10 ** (Math.floor(Math.log10(perDay)) - 2));
  return Math.floor(perDay / step) * step;
}
