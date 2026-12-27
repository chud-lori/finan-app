// Unreadable income cadence (variable / gig) degrades to a rolling-30-day runway with no payday horizon.

import { materialityFloor, isMaterial } from '../../helpers/materiality';
import { projectBalance } from './projection';
import { toCents } from '../../helpers/toCents';

const DAY_MS = 86400000;
const DEFAULT_HORIZON = 120; // days to simulate forward

const median = (xs: number[]): number => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};
const mad = (xs: number[], m: number): number => median(xs.map((x) => Math.abs(x - m)));

const toDate = (iso: string): Date => new Date(iso + 'T00:00:00Z');
const daysBetween = (a: string, b: string): number => Math.round((toDate(b).getTime() - toDate(a).getTime()) / DAY_MS);
const addDays = (iso: string, n: number): string => {
  const d = toDate(iso);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

const cadenceLabel = (gap: number): string => {
  if (gap >= 6 && gap <= 8) return 'weekly';
  if (gap >= 12 && gap <= 16) return 'biweekly';
  if (gap >= 26 && gap <= 35) return 'monthly';
  return 'irregular';
};

interface IncomeCadence {
  regular: boolean;
  cadence: string;
  medGap?: number;
  jitter?: number;
  typicalIncome?: number;
  nextIncomeDate?: string | null;
  lastIncomeDate?: string;
}

const detectIncomeCadence = (
  incomeEvents: Array<{ date: string; amount: number }> | null,
  asOf: string,
): IncomeCadence => {
  const evs = (incomeEvents || [])
    .filter((e) => e && e.date && Number(e.amount) > 0)
    .sort((a, b) => (a.date < b.date ? -1 : 1));
  if (evs.length < 3) return { regular: false, cadence: 'irregular' };

  const gaps: number[] = [];
  for (let i = 1; i < evs.length; i++) gaps.push(daysBetween(evs[i - 1].date, evs[i].date));
  const medGap = median(gaps);
  if (medGap <= 0) return { regular: false, cadence: 'irregular' };

  const label = cadenceLabel(medGap);
  const jitter = mad(gaps, medGap) / medGap; // schedule tightness
  const amounts = evs.map((e) => Number(e.amount));
  const typicalIncome = Math.round(median(amounts));

  const last = evs[evs.length - 1];
  let next = addDays(last.date, Math.round(medGap));
  let guard = 0;
  while (daysBetween(asOf, next) <= 0 && guard < 24) { next = addDays(next, Math.round(medGap)); guard++; }

  const regular = label !== 'irregular' && jitter <= 0.35;
  return {
    regular,
    cadence: regular ? label : 'irregular',
    medGap: Math.round(medGap),
    jitter: Math.round(jitter * 100) / 100,
    typicalIncome,
    nextIncomeDate: regular ? next : null,
    lastIncomeDate: last.date,
  };
};

const materialPriceChanges = (
  changes?: Array<{ merchant?: string; from?: number; to?: number }> | null,
  recurringMonthlyTotal?: number,
) => {
  const floor = materialityFloor(recurringMonthlyTotal);
  return (changes || [])
    .filter((c) => c && Number(c.to) > Number(c.from) && isMaterial(Number(c.to) - Number(c.from), floor))
    .map((c) => ({ merchant: c.merchant, from: toCents(Number(c.from)), to: toCents(Number(c.to)) }))
    .sort((a, b) => (b.to - b.from) - (a.to - a.from));
};

const PROJECTION_DAYS = 90;

interface RunwayBill {
  merchant?: string;
  dueDate?: string;
  amount?: number;
  intervalDays?: number;
}

interface RunwayInput {
  asOf?: string;
  balance?: number;
  discretionaryDaily?: number;
  horizonDays?: number;
  bills?: RunwayBill[];
  priceChanges?: Array<{ merchant?: string; from?: number; to?: number }> | null;
  recurringMonthlyTotal?: number;
  incomeEvents?: Array<{ date: string; amount: number }> | null;
}

const computeRunway = (input: RunwayInput = {}) => {
  const asOf = input.asOf || new Date().toISOString().slice(0, 10);
  const balance = Number(input.balance) || 0;
  const discretionaryDaily = Math.max(0, Math.round(Number(input.discretionaryDaily) || 0));
  const horizon = input.horizonDays || DEFAULT_HORIZON;

  const bills = (input.bills || []).filter((b) => b && b.dueDate && Number(b.amount) > 0);
  const daysLate = (b: RunwayBill): number => daysBetween(String(b.dueDate), asOf);

  // A charge that has not posted is named, not projected on a date already gone; past one full cycle it reads as ended.
  const overdueBills = bills
    .filter((b) => daysLate(b) > 0 && daysLate(b) <= (b.intervalDays || 31))
    .map((b) => ({ merchant: b.merchant, dueDate: b.dueDate, amount: Math.round(Number(b.amount)), daysLate: daysLate(b) }))
    .sort((a, b) => b.amount - a.amount);
  const liveBills = bills.filter((b) => daysLate(b) <= (b.intervalDays || 0));

  const priceChanges = materialPriceChanges(input.priceChanges, input.recurringMonthlyTotal);

  const cad = detectIncomeCadence(input.incomeEvents || null, asOf);
  const mode = cad.regular ? 'payday' : 'rolling';

  const walkInput = {
    asOf,
    balance,
    dailyPace: discretionaryDaily,
    bills: liveBills,
    income: cad.regular ? { nextDate: cad.nextIncomeDate, intervalDays: cad.medGap, amount: cad.typicalIncome } : null,
  };
  const walk = projectBalance({ ...walkInput, horizonDays: horizon });
  const runwayDays = walk.runsOut ? walk.runsOut.day : null;
  const runwayDate = walk.runsOut ? walk.runsOut.date : null;
  const occurrences = walk.bills.map((b) => ({ merchant: b.merchant, dueDate: b.date, amount: b.amount }));
  const seen = new Set();
  const nextOfEachBill = occurrences.filter((b) => !seen.has(b.merchant) && seen.add(b.merchant));

  const projection = {
    ...projectBalance({ ...walkInput, horizonDays: PROJECTION_DAYS }),
    incomeAssumed: !!cad.regular,
    overdueBills,
  };

  let daysUntilIncome: number | null = null;
  let nextIncomeDate: string | null = null;
  let expectedIncome: number | null = null;
  let billsBeforeIncome: Array<{ merchant?: string; dueDate: string; amount: number }> = [];
  let billsTotal = 0;
  let safeToSpend: number | null = null;
  let safeToSpendPerDay: number | null = null;

  if (mode === 'payday') {
    nextIncomeDate = cad.nextIncomeDate ?? null;
    // Held in a const as well: the closure below reads it, which widens the let back to null.
    const untilIncome = Math.max(0, daysBetween(asOf, String(nextIncomeDate)));
    daysUntilIncome = untilIncome;
    expectedIncome = cad.typicalIncome ?? null;
    billsBeforeIncome = occurrences.filter((b) => daysBetween(asOf, b.dueDate) <= untilIncome);
    billsTotal = billsBeforeIncome.reduce((s, b) => s + b.amount, 0);
    // Spendable today while still reaching payday non-negative after bills and run-rate.
    safeToSpend = Math.round(balance - billsTotal - discretionaryDaily * untilIncome);
    safeToSpendPerDay = untilIncome > 0 ? Math.round(safeToSpend / untilIncome) : safeToSpend;
  } else {
    // No payday horizon: safe-to-spend is just the runway cushion.
    billsBeforeIncome = nextOfEachBill.slice(0, 8);
    billsTotal = billsBeforeIncome.reduce((s, b) => s + b.amount, 0);
    safeToSpend = Math.round(balance - billsTotal);
  }

  let status: 'negative' | 'tight' | 'healthy';
  if (mode === 'payday') {
    if ((safeToSpend ?? 0) < 0) status = 'negative';          // won't reach payday without going under
    else if (runwayDays !== null && runwayDays <= (daysUntilIncome ?? 0)) status = 'tight';
    else status = 'healthy';
  } else {
    if (balance <= 0) status = 'negative';
    else if (runwayDays !== null && runwayDays <= 14) status = 'negative';
    else if (runwayDays !== null && runwayDays <= 30) status = 'tight';
    else status = 'healthy';
  }

  return {
    mode,
    asOf,
    currentBalance: Math.round(balance),
    cadence: cad.cadence,
    regularIncome: !!cad.regular,
    nextIncomeDate,
    daysUntilIncome,
    expectedIncome,
    discretionaryDaily,
    billsBeforeIncome,
    billsTotal,
    priceChanges,
    safeToSpend,
    safeToSpendPerDay,
    runwayDays,
    runwayDate,
    horizonDays: horizon,
    projection,
    status,
    note: 'A guide, not a guarantee — income timing and bills are estimated.',
  };
};

export { computeRunway, detectIncomeCadence, materialPriceChanges };
