// A year in review, built from the same Snapshot rows the monthly recap reads.
// Narrative lines stay currency-free; raw amounts ride only on `tiles` and `months`,
// which the frontend formats.

import { materialityFloor, isMaterial } from '../../helpers/materiality';
import { pctChange, topMover } from './recap';

const round = (n: number): number => Math.round(n);
const cap = (s: string | null | undefined) => (s ? String(s).charAt(0).toUpperCase() + String(s).slice(1) : s);

// Fewer than this and "your year" is a sentence about a quarter. The monthly recap
// already covers short histories, so this degrades to unavailable rather than lying.
export const MIN_MONTHS = 3;

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export const monthLabel = (yearMonth: string): string => {
  const idx = Number(String(yearMonth).slice(5, 7)) - 1;
  return MONTH_NAMES[idx] || yearMonth;
};

interface CategoryTotal {
  category: string;
  total: number;
  count?: number;
}

interface MonthSnap {
  yearMonth: string;
  income: number;
  expense: number;
  txCount: number;
  byCategory: CategoryTotal[];
}

interface YearTile {
  key: string;
  label: string;
  value: number;
  format: string;
  tone: string;
  text?: string | null;
  baseline?: number | null;
  count?: number | null;
  floor?: number;
  max?: number;
  unit?: string;
}

interface YearRecapInput {
  year?: number | null;
  months?: MonthSnap[];
  priorMonths?: MonthSnap[];
  netWorth?: { start?: number | null; end?: number | null };
  streak?: { longest?: number };
  health?: { score?: number | null } | null;
}

const sum = (rows: MonthSnap[], field: 'income' | 'expense' | 'txCount'): number =>
  rows.reduce((acc, m) => acc + (m[field] || 0), 0);

// One merged category table for the whole span.
export const rollUpCategories = (rows: MonthSnap[]): CategoryTotal[] => {
  const merged = new Map<string, CategoryTotal>();
  for (const month of rows) {
    for (const row of month.byCategory || []) {
      const key = (row.category || '').toLowerCase();
      if (!key) continue;
      const seen = merged.get(key);
      if (seen) {
        seen.total += row.total || 0;
        seen.count = (seen.count || 0) + (row.count || 0);
      } else {
        // Keyed and stored lowercase: topMover matches on the exact string, so a
        // "Food" row one year and "food" the next would otherwise never pair up.
        merged.set(key, { category: key, total: row.total || 0, count: row.count || 0 });
      }
    }
  }
  return [...merged.values()].sort((a, b) => b.total - a.total);
};

export const buildYearRecap = (input: YearRecapInput = {}) => {
  const year = input.year ?? null;
  const months = [...(input.months || [])].sort((a, b) => a.yearMonth.localeCompare(b.yearMonth));
  const priorMonths = input.priorMonths || [];
  const netWorth = input.netWorth || { start: null, end: null };
  const streak = input.streak || { longest: 0 };
  const health = input.health || null;

  if (months.length < MIN_MONTHS) {
    return {
      available: false,
      year,
      monthsCovered: months.length,
      coverage: months.map((m) => m.yearMonth),
      reason: `A year in review needs at least ${MIN_MONTHS} complete months. This year has ${months.length} so far.`,
      narrative: [],
      tiles: [],
      months: [],
      topCategories: [],
    };
  }

  const income = round(sum(months, 'income'));
  const expense = round(sum(months, 'expense'));
  const txCount = sum(months, 'txCount');
  const net = income - expense;
  const savingsRate = income > 0 ? round((net / income) * 100) : null;

  // Last year is compared over the SAME months, so a partial year is never read as a
  // collapse against a full one.
  const covered = new Set(months.map((m) => m.yearMonth.slice(5, 7)));
  const priorComparable = priorMonths.filter((m) => covered.has(m.yearMonth.slice(5, 7)));
  const priorExpense = priorComparable.length ? round(sum(priorComparable, 'expense')) : null;
  const sameSpan = priorComparable.length === months.length;

  const floor = materialityFloor(expense, priorExpense || 0);
  const yoyChange = priorExpense == null ? null : expense - priorExpense;
  const yoyMoved = yoyChange != null && sameSpan && isMaterial(yoyChange, floor);
  const yoyPct = yoyMoved ? pctChange(expense, priorExpense) : null;

  const categories = rollUpCategories(months);
  const top = categories[0] || null;
  const topPct = top && expense > 0 ? round((top.total / expense) * 100) : null;
  const mover = sameSpan
    ? topMover(categories, rollUpCategories(priorComparable), floor)
    : null;

  const spendMonths = months.filter((m) => (m.expense || 0) > 0);
  const busiest = spendMonths.length
    ? spendMonths.reduce((a, b) => ((b.expense || 0) > (a.expense || 0) ? b : a))
    : null;
  const leanest = spendMonths.length
    ? spendMonths.reduce((a, b) => ((b.expense || 0) < (a.expense || 0) ? b : a))
    : null;

  const nwDelta = pctChange(netWorth.end, netWorth.start);

  const narrative: string[] = [];
  const spanLabel = year == null ? 'this year' : String(year);
  const partial = months.length < 12;

  narrative.push(partial
    ? `Here is your ${spanLabel} so far, across ${months.length} complete months.`
    : `Here is your ${spanLabel}, all twelve months of it.`);

  if (net >= 0) {
    narrative.push(savingsRate != null
      ? `You kept ${savingsRate}% of everything you earned.`
      : 'Your income covered your spending across the year.');
  } else {
    narrative.push('You spent more than you earned across the year.');
  }

  if (yoyMoved && yoyPct != null) {
    narrative.push(yoyChange! > 0
      ? `That is ${yoyPct}% more than the same months last year.`
      : `That is ${Math.abs(yoyPct)}% less than the same months last year, which is real restraint.`);
  } else if (priorExpense != null && sameSpan) {
    narrative.push('Your spending landed close to the same months last year.');
  }

  if (top && topPct != null) {
    narrative.push(`${cap(top.category)} took the biggest share, at ${topPct}% of everything you spent.`);
  }

  if (busiest) {
    narrative.push(`${monthLabel(busiest.yearMonth)} was your heaviest month.`);
  }
  if (leanest && busiest && leanest.yearMonth !== busiest.yearMonth) {
    narrative.push(`${monthLabel(leanest.yearMonth)} was your lightest.`);
  }

  if (mover) {
    narrative.push(mover.count === 1
      ? `${cap(mover.category)} climbed the most against last year, on a single purchase.`
      : `${cap(mover.category)} climbed the most against last year.`);
  }

  if (nwDelta != null) {
    if (nwDelta > 0) narrative.push(`Your net worth grew ${nwDelta}% across the year.`);
    else if (nwDelta < 0) narrative.push(`Your net worth slipped ${Math.abs(nwDelta)}% across the year.`);
  }

  if ((streak.longest || 0) > 1) {
    narrative.push(`Your longest logging streak ran ${streak.longest} days.`);
  }

  narrative.push(`Altogether you logged ${txCount} transaction${txCount === 1 ? '' : 's'}.`);

  const tiles: YearTile[] = [
    { key: 'net', label: net >= 0 ? 'Net saved' : 'Net shortfall', value: net, format: 'currency', tone: net >= 0 ? 'positive' : 'negative' },
    { key: 'income', label: 'Earned', value: income, format: 'currency', tone: 'neutral' },
    {
      key: 'expense', label: 'Spent', value: expense, format: 'currency',
      baseline: sameSpan ? priorExpense : null,
      floor,
      tone: !yoyMoved ? 'neutral' : yoyChange! < 0 ? 'positive' : 'negative',
    },
  ];

  if (savingsRate != null) {
    tiles.push({ key: 'savingsRate', label: 'Savings rate', value: savingsRate, format: 'percent', tone: savingsRate >= 0 ? 'positive' : 'negative' });
  }
  if (top && topPct != null) {
    tiles.push({ key: 'topCategory', label: 'Top category', text: cap(top.category), value: topPct, format: 'percent', tone: 'neutral' });
  }
  if (busiest) {
    tiles.push({ key: 'busiestMonth', label: 'Heaviest month', text: monthLabel(busiest.yearMonth), value: round(busiest.expense || 0), format: 'currency', tone: 'neutral' });
  }
  if (mover) {
    tiles.push({ key: 'topMover', label: 'Biggest climb', text: cap(mover.category), value: mover.to, baseline: mover.from, count: mover.count, format: 'currency', tone: 'negative' });
  }
  if (netWorth.end != null) {
    const start = netWorth.start == null ? null : round(netWorth.start);
    const change = start == null ? null : round(netWorth.end) - start;
    tiles.push({
      key: 'netWorth', label: 'Net worth', value: round(netWorth.end), format: 'currency',
      baseline: start,
      floor: materialityFloor(netWorth.end, netWorth.start),
      tone: change == null ? 'neutral' : change >= 0 ? 'positive' : 'negative',
    });
  }
  if (health && health.score != null) {
    tiles.push({ key: 'health', label: 'Health score', value: health.score, format: 'number', max: 100, tone: 'neutral' });
  }
  tiles.push({ key: 'txCount', label: 'Transactions', value: txCount, format: 'number', tone: 'neutral' });
  tiles.push({ key: 'streak', label: 'Longest streak', value: streak.longest || 0, format: 'number', unit: 'days', tone: 'neutral' });

  return {
    available: true,
    year,
    monthsCovered: months.length,
    partial,
    coverage: months.map((m) => m.yearMonth),
    materialityFloor: round(floor),
    narrative,
    tiles,
    // The per-month series powers the chart slide; the frontend formats the amounts.
    months: months.map((m) => ({
      yearMonth: m.yearMonth,
      label: monthLabel(m.yearMonth),
      income: round(m.income || 0),
      expense: round(m.expense || 0),
    })),
    topCategories: categories.slice(0, 5).map((c) => ({
      category: c.category,
      total: round(c.total),
      count: c.count || 0,
      share: expense > 0 ? round((c.total / expense) * 100) : null,
    })),
  };
};
