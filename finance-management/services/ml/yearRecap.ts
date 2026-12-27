// A year in review, built from the same Snapshot rows the monthly recap reads.
// Narrative lines stay currency-free; raw amounts ride only on `tiles` and `months`,
// which the frontend formats.

import { materialityFloor, isMaterial } from '../../helpers/materiality';
import { toCents } from '../../helpers/toCents';
import { pctChange, topMover } from './recap';
import { buildYearStory, type CategoryTotal, type MonthSnap, type StoryExtras } from './yearStory';

const round = (n: number): number => Math.round(n);
const cap = (s: string | null | undefined) => (s ? String(s).charAt(0).toUpperCase() + String(s).slice(1) : s);

// Fewer than this and "your year" is a sentence about a quarter. The monthly recap
// already covers short histories.
export const MIN_MONTHS = 3;

// Until a new year has enough complete months, the default is the one that just ended.
export const defaultRecapYear = (lastCompleteMonth: string): number => {
  const [year, month] = lastCompleteMonth.split('-').map(Number);
  return month < MIN_MONTHS ? year - 1 : year;
};

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export const monthLabel = (yearMonth: string): string => {
  const idx = Number(String(yearMonth).slice(5, 7)) - 1;
  return MONTH_NAMES[idx] || yearMonth;
};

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
}

interface YearRecapInput extends StoryExtras {
  year: number;
  // The year has not finished yet, so its totals are "so far".
  inProgress?: boolean;
  months?: MonthSnap[];
  priorMonths?: MonthSnap[];
  netWorth?: { start?: number | null; end?: number | null };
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
        // Stored lowercase because topMover pairs the two years on the exact string.
        merged.set(key, { category: key, total: row.total || 0, count: row.count || 0 });
      }
    }
  }
  return [...merged.values()].sort((a, b) => b.total - a.total || a.category.localeCompare(b.category));
};

export const buildYearRecap = (input: YearRecapInput) => {
  const { year, inProgress = false } = input;
  const months = [...(input.months || [])].sort((a, b) => a.yearMonth.localeCompare(b.yearMonth));
  const priorMonths = input.priorMonths || [];
  const netWorth = input.netWorth || { start: null, end: null };

  if (months.length < MIN_MONTHS) {
    return {
      available: false,
      year,
      monthsCovered: months.length,
      coverage: months.map((m) => m.yearMonth),
      inProgress,
      reason: `A year in review needs at least ${MIN_MONTHS} complete months. ${year} has ${months.length}.`,
      narrative: [],
      tiles: [],
      months: [],
      topCategories: [],
    };
  }

  const income = toCents(sum(months, 'income'));
  const expense = toCents(sum(months, 'expense'));
  const txCount = sum(months, 'txCount');
  const net = toCents(income - expense);
  const savingsRate = income > 0 ? round((net / income) * 100) : null;

  // Compared over the SAME months, and only when the prior year has every one of them,
  // so a partial year is never read as a collapse against a full one.
  const covered = new Set(months.map((m) => m.yearMonth.slice(5, 7)));
  const priorComparable = priorMonths.filter((m) => covered.has(m.yearMonth.slice(5, 7)));
  const comparable = priorComparable.length === months.length;
  const priorExpense = comparable ? toCents(sum(priorComparable, 'expense')) : null;

  const floor = materialityFloor(expense, priorExpense || 0);
  const yoyChange = priorExpense == null ? null : expense - priorExpense;
  const yoyMoved = yoyChange != null && isMaterial(yoyChange, floor);
  // A percentage on a near-zero base is noise, so it needs a material base too.
  const yoyPct = yoyMoved && isMaterial(priorExpense, floor) ? pctChange(expense, priorExpense) : null;

  const categories = rollUpCategories(months);
  const top = categories[0] || null;
  const topPct = top && expense > 0 ? round((top.total / expense) * 100) : null;
  const mover = comparable ? topMover(categories, rollUpCategories(priorComparable), floor) : null;

  const spendMonths = months.filter((m) => (m.expense || 0) > 0);
  const busiest = spendMonths.length
    ? spendMonths.reduce((a, b) => ((b.expense || 0) > (a.expense || 0) ? b : a))
    : null;
  const leanest = spendMonths.length
    ? spendMonths.reduce((a, b) => ((b.expense || 0) < (a.expense || 0) ? b : a))
    : null;

  // A tiny opening figure would turn any growth into a meaningless percentage.
  const nwDelta = isMaterial(netWorth.start, materialityFloor(netWorth.start, netWorth.end))
    ? pctChange(netWorth.end, netWorth.start)
    : null;

  const narrative: string[] = [];
  const n = months.length;
  const span = inProgress ? 'so far this year' : n < 12 ? 'across those months' : 'across the year';
  if (inProgress) narrative.push(`Here is your ${year} so far, across ${n} complete months.`);
  else if (n < 12) narrative.push(`Here is your ${year}, across the ${n} months you logged.`);
  else narrative.push(`Here is your ${year}, all twelve months of it.`);

  if (net >= 0) {
    narrative.push(savingsRate != null
      ? `You kept ${savingsRate}% of everything you earned.`
      : `Your income covered your spending ${span}.`);
  } else {
    narrative.push(`You spent more than you earned ${span}.`);
  }

  if (yoyChange != null) {
    const base = `the same months of ${year - 1}`;
    if (!yoyMoved) {
      narrative.push(`Your spending landed close to ${base}.`);
    } else {
      const direction = yoyChange > 0 ? 'more' : 'less';
      const size = yoyPct == null ? '' : `${Math.abs(yoyPct)}% `;
      narrative.push(`You spent ${size}${direction} than in ${base}.`);
    }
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
      ? `${cap(mover.category)} climbed the most against ${year - 1}, on a single purchase.`
      : `${cap(mover.category)} climbed the most against ${year - 1}.`);
  }

  if (nwDelta != null) {
    if (nwDelta > 0) narrative.push(`Your net worth grew ${nwDelta}% ${span}.`);
    else if (nwDelta < 0) narrative.push(`Your net worth slipped ${Math.abs(nwDelta)}% ${span}.`);
  }

  narrative.push(`Altogether you logged ${txCount} transaction${txCount === 1 ? '' : 's'}.`);

  const tiles: YearTile[] = [
    { key: 'net', label: net >= 0 ? 'Net saved' : 'Net shortfall', value: net, format: 'currency', tone: net >= 0 ? 'positive' : 'negative' },
    { key: 'income', label: 'Earned', value: income, format: 'currency', tone: 'neutral' },
    {
      key: 'expense', label: 'Spent', value: expense, format: 'currency',
      baseline: priorExpense,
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
    tiles.push({ key: 'busiestMonth', label: 'Heaviest month', text: monthLabel(busiest.yearMonth), value: toCents(busiest.expense || 0), format: 'currency', tone: 'neutral' });
  }
  if (mover) {
    tiles.push({ key: 'topMover', label: 'Biggest climb', text: cap(mover.category), value: mover.to, baseline: mover.from, count: mover.count, format: 'currency', tone: 'negative' });
  }
  if (netWorth.end != null) {
    const start = netWorth.start == null ? null : toCents(netWorth.start);
    const change = start == null ? null : netWorth.end - start;
    tiles.push({
      key: 'netWorth', label: 'Net worth', value: toCents(netWorth.end), format: 'currency',
      baseline: start,
      floor: materialityFloor(netWorth.end, netWorth.start),
      tone: change == null ? 'neutral' : change >= 0 ? 'positive' : 'negative',
    });
  }
  const topCategories = categories.slice(0, 5).map((c) => ({
    category: c.category,
    total: toCents(c.total),
    count: c.count || 0,
    share: expense > 0 ? round((c.total / expense) * 100) : null,
  }));

  tiles.push({ key: 'txCount', label: 'Transactions', value: txCount, format: 'number', tone: 'neutral' });

  return {
    available: true,
    year,
    monthsCovered: months.length,
    inProgress,
    coverage: months.map((m) => m.yearMonth),
    materialityFloor: toCents(floor),
    narrative,
    tiles,
    // The per-month series powers the chart slide; the frontend formats the amounts.
    months: months.map((m) => ({
      yearMonth: m.yearMonth,
      label: monthLabel(m.yearMonth),
      income: toCents(m.income || 0),
      expense: toCents(m.expense || 0),
    })),
    topCategories,
    story: buildYearStory({
      year,
      months,
      priorMonths: comparable ? priorComparable : null,
      categories,
      priorCategories: rollUpCategories(priorComparable),
      topCategories,
      netWorth,
      loggedDays: input.loggedDays,
      invested: input.invested,
      projects: input.projects,
      goals: input.goals,
    }),
  };
};
