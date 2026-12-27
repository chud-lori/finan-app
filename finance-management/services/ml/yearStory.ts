// The figures behind the year-in-review story. Numbers only: the frontend writes the sentences.

import { toCents } from '../../helpers/toCents';

const STANDOUT_OVER_SECOND = 1.05;
const EXCEPTION_OVER_USUAL = 1.3;
const EVEN_RANGE = 0.25;
const MIN_EVEN_MONTHS = 3;
const STEADY_SHARE = 10 / 12;
const REGULAR_SHARE = 9 / 12;
const CAREFUL_RUN_DAYS = 21;
const LISTED = 3;
const PRIOR_CATEGORIES = 10;

export interface CategoryTotal {
  category: string;
  total: number;
  count?: number;
}

export interface MonthSnap {
  yearMonth: string;
  income: number;
  expense: number;
  txCount: number;
  byCategory: CategoryTotal[];
}

export interface StoryProject {
  name: string;
  spent: number;
  count: number;
  // Null when there is none, or when the budget also covers cost outside the year or savings.
  budget: number | null;
}

export interface StoryGoal {
  name: string;
  saved: number;
  target: number;
  reached: boolean;
}

export interface StoryExtras {
  loggedDays?: string[];
  invested?: CategoryTotal[];
  projects?: StoryProject[];
  goals?: StoryGoal[];
}

interface StoryInput extends StoryExtras {
  year: number;
  months: MonthSnap[];
  // The same months a year earlier, or null unless every one of them exists.
  priorMonths: MonthSnap[] | null;
  categories: CategoryTotal[];
  priorCategories: CategoryTotal[];
  topCategories: { total: number }[];
  netWorth: { start?: number | null; end?: number | null };
}

const sumOf = (rows: MonthSnap[], field: 'income' | 'expense' | 'txCount'): number =>
  rows.reduce((acc, m) => acc + (m[field] || 0), 0);

const median = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

const DAY_MS = 86_400_000;

// `days` are 'YYYY-MM-DD' in the user's own timezone, so plain UTC arithmetic is exact.
export const longestRun = (days: string[]): number => {
  const stamps = [...new Set(days)].map((d) => Date.parse(`${d}T00:00:00Z`)).sort((a, b) => a - b);
  let best = 0;
  let run = 0;
  stamps.forEach((stamp, i) => {
    run = i > 0 && stamp - stamps[i - 1] === DAY_MS ? run + 1 : 1;
    best = Math.max(best, run);
  });
  return best;
};

const categoryIn = (month: MonthSnap, category: string): number =>
  (month.byCategory || [])
    .filter((c) => (c.category || '').toLowerCase() === category)
    .reduce((acc, c) => acc + (c.total || 0), 0);

// The category furthest above its own usual month, when it explains most of the rise.
const causeOf = (top: MonthSnap, others: MonthSnap[], rise: number) => {
  const names = new Set((top.byCategory || []).map((c) => (c.category || '').toLowerCase()).filter(Boolean));
  let best: { category: string; amount: number; excess: number } | null = null;
  for (const category of names) {
    const amount = categoryIn(top, category);
    const excess = amount - median(others.map((m) => categoryIn(m, category)));
    if (!best || excess > best.excess) best = { category, amount, excess };
  }
  return best && best.excess > rise / 2 ? { category: best.category, amount: toCents(best.amount) } : null;
};

export const findStandout = (months: MonthSnap[]) => {
  const ranked = [...months].sort((a, b) => b.expense - a.expense);
  const [top, second] = ranked;
  const usual = median(months.map((m) => m.expense));
  if (!top || !second || usual <= 0 || top.expense < second.expense * STANDOUT_OVER_SECOND) return null;
  return {
    yearMonth: top.yearMonth,
    amount: toCents(top.expense),
    usual: toCents(usual),
    cause: causeOf(top, ranked.slice(1), top.expense - usual),
  };
};

export const pickLabel = (months: MonthSnap[], run: number) => {
  const standout = findStandout(months);
  const leavesOut = standout && standout.amount >= standout.usual * EXCEPTION_OVER_USUAL ? standout.yearMonth : null;
  const amounts = months.filter((m) => m.yearMonth !== leavesOut).map((m) => m.expense);
  const low = Math.min(...amounts);
  const high = Math.max(...amounts);
  const usual = median(amounts);
  const even = amounts.length >= MIN_EVEN_MONTHS && usual > 0 && (high - low) / usual <= EVEN_RANGE;
  const monthsAhead = months.filter((m) => m.income > m.expense).length;
  const share = monthsAhead / months.length;

  const key = share >= STEADY_SHARE && even ? 'steady_saver'
    : share >= REGULAR_SHARE ? 'regular_saver'
      : run >= CAREFUL_RUN_DAYS ? 'careful_recorder'
        : even ? 'even_spender' : null;
  return key && { key, monthsAhead, low: toCents(low), high: toCents(high), leavesOut };
};

// The fewest months out of `count` that reach `share`.
const monthsFor = (share: number, count: number): number => Math.ceil(share * count - 1e-9);

// The profile's habit title: the same titles as the year in review, plus what the next one takes.
export const pickHabit = (months: MonthSnap[], run: number) => {
  const count = months.length;
  if (count < MIN_EVEN_MONTHS) return { key: null, months: count, monthsNeeded: MIN_EVEN_MONTHS, next: null };
  const label = pickLabel(months, run);
  const key = label?.key ?? null;
  const monthsAhead = months.filter((m) => m.income > m.expense).length;
  const goal = key === 'regular_saver' ? { key: 'steady_saver', need: monthsFor(STEADY_SHARE, count) }
    : { key: 'regular_saver', need: monthsFor(REGULAR_SHARE, count) };
  return {
    key,
    months: count,
    monthsAhead,
    longestRun: run,
    hasException: Boolean(label?.leavesOut),
    hasIncome: months.some((m) => m.income > 0),
    next: key === 'steady_saver' ? null : goal,
  };
};

const inSeries = (m: MonthSnap) => ({ yearMonth: m.yearMonth, income: toCents(m.income), expense: toCents(m.expense) });

export const buildYearStory = (input: StoryInput) => {
  const { year, months, priorMonths, categories, netWorth } = input;
  const income = toCents(sumOf(months, 'income'));
  const expense = toCents(sumOf(months, 'expense'));
  const run = longestRun(input.loggedDays || []);
  const invested = (input.invested || []).filter((c) => c.total > 0).sort((a, b) => b.total - a.total);
  const most = categories.reduce<CategoryTotal | null>(
    (best, c) => ((c.count || 0) > (best?.count || 0) ? c : best), null);

  return {
    income,
    expense,
    kept: toCents(income - expense),
    txCount: sumOf(months, 'txCount'),
    longestRun: run,
    otherSpending: toCents(Math.max(expense - input.topCategories.reduce((acc, c) => acc + c.total, 0), 0)),
    mostRecorded: most ? { category: most.category, count: most.count || 0 } : null,
    standout: findStandout(months),
    invested: invested.length ? {
      amount: toCents(invested.reduce((acc, c) => acc + c.total, 0)),
      categories: invested.map((c) => ({ category: c.category, total: toCents(c.total) })),
    } : null,
    netWorth: netWorth.end == null ? null : {
      start: netWorth.start == null ? null : toCents(netWorth.start),
      end: toCents(netWorth.end),
    },
    projects: (input.projects || [])
      .filter((p) => p.spent > 0)
      .sort((a, b) => b.spent - a.spent)
      .slice(0, LISTED)
      .map((p) => ({ ...p, spent: toCents(p.spent) })),
    goals: (input.goals || [])
      .filter((g) => g.target > 0)
      .sort((a, b) => Number(b.reached) - Number(a.reached) || b.saved / b.target - a.saved / a.target)
      .slice(0, LISTED),
    prior: priorMonths && {
      year: year - 1,
      income: toCents(sumOf(priorMonths, 'income')),
      expense: toCents(sumOf(priorMonths, 'expense')),
      months: priorMonths.map(inSeries),
      topCategories: input.priorCategories.slice(0, PRIOR_CATEGORIES)
        .map((c) => ({ category: c.category, total: toCents(c.total) })),
    },
    label: pickLabel(months, run),
  };
};
