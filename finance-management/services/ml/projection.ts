// Balance walked forward one day at a time: the everyday pace every day, each bill on its due date, income on its pay dates.

const DAY_MS = 86400000;
const CHECKPOINT_DAYS = [30, 60, 90];

const toDate = (iso: string): Date => new Date(iso + 'T00:00:00Z');
const daysBetween = (a: string, b: string): number =>
  Math.round((toDate(b).getTime() - toDate(a).getTime()) / DAY_MS);
const addDays = (iso: string, n: number): string => {
  const d = toDate(iso);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

export interface ProjectionBill {
  merchant?: string;
  dueDate?: string;
  amount?: number;
  intervalDays?: number;
}

export interface ProjectionIncome {
  nextDate?: string | null;
  intervalDays?: number;
  amount?: number;
}

export interface ProjectionInput {
  asOf: string;
  balance: number;
  dailyPace: number;
  bills?: ProjectionBill[];
  income?: ProjectionIncome | null;
  horizonDays?: number;
}

// Dates from `first` stepping by `intervalDays`, kept when they fall in [asOf, asOf + horizon]; no interval means one date.
export const occurrences = (
  first: string | null | undefined,
  intervalDays: number | null | undefined,
  asOf: string,
  horizon: number,
): string[] => {
  const out: string[] = [];
  if (!first) return out;
  const step = Math.round(Number(intervalDays) || 0);
  let date = first;
  for (let guard = 0; guard < 400 && daysBetween(asOf, date) <= horizon; guard++) {
    if (daysBetween(asOf, date) >= 0) out.push(date);
    if (step <= 0) break;
    date = addDays(date, step);
  }
  return out;
};

export const projectBalance = ({
  asOf,
  balance,
  dailyPace,
  bills = [],
  income = null,
  horizonDays = 90,
}: ProjectionInput) => {
  const start = Math.round(Number(balance) || 0);
  const pace = Math.max(0, Math.round(Number(dailyPace) || 0));
  const deltaByDay = new Map<number, number>();
  // Something due today has not moved the balance yet, so it lands in the first step rather than on day 0.
  const dayOf = (date: string): number => Math.max(1, daysBetween(asOf, date));
  const book = (date: string, amount: number) =>
    deltaByDay.set(dayOf(date), (deltaByDay.get(dayOf(date)) || 0) + amount);

  const billEvents: Array<{ merchant?: string; date: string; amount: number }> = [];
  for (const b of bills || []) {
    const amount = Math.round(Number(b && b.amount));
    if (!(amount > 0)) continue;
    for (const date of occurrences(b.dueDate, b.intervalDays, asOf, horizonDays)) {
      billEvents.push({ merchant: b.merchant, date, amount });
      book(date, -amount);
    }
  }
  billEvents.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

  const incomeEvents: Array<{ date: string; amount: number }> = [];
  const incomeAmount = Math.round(Number(income && income.amount) || 0);
  if (income && incomeAmount > 0) {
    for (const date of occurrences(income.nextDate, income.intervalDays, asOf, horizonDays)) {
      incomeEvents.push({ date, amount: incomeAmount });
      book(date, incomeAmount);
    }
  }

  const points = [{ date: asOf, balance: start }];
  let running = start;
  let lowest = { day: 0, date: asOf, balance: start };
  let runsOut: { day: number; date: string } | null = null;
  for (let day = 1; day <= horizonDays; day++) {
    running += (deltaByDay.get(day) || 0) - pace;
    const date = addDays(asOf, day);
    points.push({ date, balance: running });
    if (running < lowest.balance) lowest = { day, date, balance: running };
    if (running < 0 && !runsOut) runsOut = { day, date };
  }

  const checkpoints = CHECKPOINT_DAYS
    .filter((d) => d <= horizonDays)
    .map((day) => ({ day, date: points[day].date, balance: points[day].balance }));

  return { asOf, horizonDays, startBalance: start, dailyPace: pace, points, checkpoints, bills: billEvents, income: incomeEvents, lowest, runsOut };
};

export { daysBetween, addDays };
