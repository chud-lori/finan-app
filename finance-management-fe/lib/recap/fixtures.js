// Invented figures in the shape `GET /api/transaction/recap/year` returns, for the unit and browser tests.
const SPENDING = [4100, 3720, 9050, 4020, 4340, 4650, 4310, 4280, 3650, 4480, 4300, 4400];

const total = (values) => values.reduce((sum, value) => sum + value, 0);
const byAmount = (a, b) => b.total - a.total;

const NOTHING_ELSE = { invested: null, netWorth: null, projects: [], goals: [], prior: null };

// Everything that can be added up is added up here, so a changed month cannot leave a wrong total behind.
export const yearRecap = ({ year = 2026, inProgress = false, spending = SPENDING, income = 6400, numbers, categories, story = {}, ...rest } = {}) => {
  const months = spending.map((expense, i) => ({
    yearMonth: `${year}-${String(numbers ? numbers[i] : i + 1).padStart(2, '0')}`,
    income: Array.isArray(income) ? income[i] : income,
    expense,
  }));
  const [earned, spent] = [total(months.map(m => m.income)), total(spending)];
  const topCategories = (categories ?? [
    ['rent', 0.3255, 12], ['food', 0.1342, 312], ['travel', 0.1139, 9], ['transport', 0.0991, 140], ['bills', 0.094, 36],
  ]).map(([category, share, count]) => ({ category, total: Math.round(spent * share), count, share: Math.round(share * 100) }))
    .filter(c => c.total > 0)
    .sort(byAmount);
  const most = [...topCategories].sort((a, b) => b.count - a.count)[0];
  const highest = Math.max(...spending);
  const sorted = [...spending].sort((a, b) => a - b);
  const usual = (sorted[Math.floor(sorted.length / 2)] + sorted[Math.ceil(sorted.length / 2) - 1]) / 2;
  return {
    available: true,
    year,
    inProgress,
    monthsCovered: months.length,
    coverage: months.map(m => m.yearMonth),
    months,
    topCategories,
    tiles: [],
    narrative: [],
    fingerprint: '0123456789abcdef',
    story: {
      income: earned,
      expense: spent,
      kept: earned - spent,
      txCount: 1284,
      longestRun: 41,
      otherSpending: spent - total(topCategories.map(c => c.total)),
      mostRecorded: most ? { category: most.category, count: most.count } : null,
      standout: highest > 0 ? {
        yearMonth: months[spending.indexOf(highest)].yearMonth,
        amount: highest,
        usual,
        cause: topCategories[2] ? { category: topCategories[2].category, amount: Math.round(highest * 0.52) } : null,
      } : null,
      invested: { amount: Math.round(earned * 0.156), categories: [{ category: 'investments', total: Math.round(earned * 0.156) }] },
      netWorth: { start: 84000, end: 107000 },
      projects: [
        { name: 'Lisbon trip', spent: 5900, count: 23, budget: 6500 },
        { name: 'Home office', spent: 1240, count: 6, budget: null },
      ],
      goals: [
        { name: 'Emergency fund', saved: 10000, target: 10000, reached: true },
        { name: 'New laptop', saved: 1150, target: 1800, reached: false },
      ],
      prior: null,
      label: { key: 'steady_saver', monthsAhead: 11, low: 3650, high: 4650, leavesOut: `${year}-03` },
      ...story,
    },
    ...rest,
  };
};

const lastYear = (months, categories, income = 6000) => ({
  year: 2025,
  income: income * months.length,
  expense: total(months),
  months: months.map((expense, i) => ({ yearMonth: `2025-${String(i + 1).padStart(2, '0')}`, income, expense })),
  topCategories: categories.map(([category, amount]) => ({ category, total: amount })),
});

const LONG = 'Renovating grandmother’s old kitchen and the bathroom upstairs';

// Every kind of year the endpoint can describe, the awkward ones included.
export const YEARS = {
  full: yearRecap(),
  plain: yearRecap({ story: NOTHING_ELSE }),
  withLastYear: yearRecap({
    story: {
      ...NOTHING_ELSE,
      prior: lastYear(
        [4050, 3900, 4300, 4200, 4500, 4400, 4700, 4150, 4000, 4350, 4450, 4900],
        [['rent', 17400], ['food', 7100], ['travel', 2100], ['transport', 5300], ['bills', 5000]],
      ),
    },
  }),
  soFar: yearRecap({
    inProgress: true,
    spending: SPENDING.slice(0, 11),
    story: {
      netWorth: { start: null, end: 107000 },
      goals: [{ name: 'New laptop', saved: 1150, target: 1800, reached: false }],
      projects: [{ name: 'Lisbon trip', spent: 5900, count: 23, budget: 5500 }],
      prior: lastYear([4050, 3900, 4300, 4200, 4500, 4400, 4700, 4150, 4000, 4350, 4450], [['rent', 17000], ['travel', 2100]]),
      label: { key: 'regular_saver', monthsAhead: 10, low: 3650, high: 9050, leavesOut: null },
    },
  }),
  overspent: yearRecap({
    income: 4400,
    story: {
      invested: null,
      netWorth: { start: 84000, end: 81500 },
      projects: [{ name: 'Lisbon trip', spent: 5900, count: 23, budget: 5500 }, { name: 'Garden', spent: 2400, count: 14, budget: 3000 }, { name: 'Bicycle', spent: 1900, count: 3, budget: null }],
      goals: [
        { name: 'Emergency fund', saved: 0, target: 10000, reached: false },
        { name: 'New laptop', saved: 90, target: 1800, reached: false },
        { name: 'Piano', saved: 2600, target: 2600, reached: true },
      ],
      label: { key: 'careful_recorder', monthsAhead: 5, low: 3650, high: 4650, leavesOut: '2026-03' },
    },
  }),
  intoDebt: yearRecap({
    income: 4400,
    story: { netWorth: { start: 1000, end: -500 }, projects: [], goals: [], label: null },
  }),
  threeMonths: yearRecap({
    inProgress: true,
    spending: [2100, 3900, 2300],
    numbers: [2, 5, 9],
    income: [0, 5200, 6100],
    categories: [['rent', 1, 3]],
    story: { ...NOTHING_ELSE, txCount: 1, longestRun: 1, label: { key: 'even_spender', monthsAhead: 1, low: 2100, high: 2300, leavesOut: '2026-05' } },
  }),
  noIncome: yearRecap({
    income: 0,
    story: { netWorth: { start: -2400, end: -900 }, invested: null, label: null },
  }),
  noSpending: yearRecap({
    spending: [0, 0, 0, 0],
    story: { standout: null, mostRecorded: null, netWorth: { start: 0, end: 5000 }, projects: [], label: null },
  }),
  nothingAtAll: yearRecap({ spending: [0, 0, 0], income: 0, story: { ...NOTHING_ELSE, standout: null, mostRecorded: null, txCount: 0, longestRun: 0, label: null } }),
  mostlySaved: yearRecap({
    income: 90000,
    story: { netWorth: { start: 400, end: 962000 }, prior: lastYear(Array(12).fill(90), [['rent', 300]]), projects: [], goals: [] },
  }),
  rupiah: yearRecap({
    spending: SPENDING.map(m => m * 16700),
    income: 107_000_000,
    story: {
      netWorth: { start: 1_402_800_000, end: 1_786_900_000 },
      projects: [{ name: 'Lisbon trip', spent: 98_530_000, count: 23, budget: 108_550_000 }, { name: 'Home office', spent: 20_708_000, count: 6, budget: null }],
      goals: [{ name: 'Emergency fund', saved: 167_000_000, target: 167_000_000, reached: true }, { name: 'New laptop', saved: 19_205_000, target: 30_060_000, reached: false }],
      label: { key: 'steady_saver', monthsAhead: 11, low: 60_955_000, high: 77_655_000, leavesOut: '2026-03' },
    },
  }),
  longNames: yearRecap({
    categories: [['professional education and certification', 0.34, 9], ['مواد غذائية', 0.2, 1312], ['🍜 noodles & 👨‍👩‍👧 dinners', 0.16, 88], ['交通費', 0.09, 44], ['wwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwwww', 0.08, 3]],
    story: {
      invested: { amount: 9000, categories: [{ category: 'retirement and long term government bonds', total: 9000 }] },
      netWorth: { start: 107000, end: 107000 },
      projects: [{ name: LONG, spent: 5900, count: 1023, budget: 6500 }, { name: 'رحلة إلى لشبونة', spent: 4240, count: 6, budget: null }],
      goals: [{ name: LONG, saved: 1150, target: 1800, reached: false }, { name: 'W'.repeat(60), saved: 10, target: 1800, reached: false }, { name: '🎻', saved: 5, target: 5, reached: true }],
      prior: lastYear(Array(12).fill(4300), [['professional education and certification', 2200]]),
    },
  }),
};
