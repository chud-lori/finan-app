// Invented figures for the year recap tests, in the shape `GET /api/transaction/recap/year` returns.
const NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November'];
const SPEND = [4200, 3900, 4100, 3150, 4300, 4600, 4450, 4700, 4250, 6100, 4500];

export const yearRecap = (over = {}) => {
  const months = NAMES.map((label, i) => ({
    yearMonth: `2026-${String(i + 1).padStart(2, '0')}`, label, income: i === 0 ? 9000 : 5500, expense: SPEND[i],
  }));
  return {
    available: true,
    year: 2026,
    inProgress: true,
    monthsCovered: months.length,
    coverage: months.map(m => m.yearMonth),
    materialityFloor: 1069,
    narrative: [],
    tiles: [
      { key: 'net', label: 'Net saved', value: 15750, format: 'currency', tone: 'positive' },
      { key: 'income', label: 'Earned', value: 64000, format: 'currency', tone: 'neutral' },
      { key: 'expense', label: 'Spent', value: 48250, baseline: 53450, floor: 1069, format: 'currency', tone: 'positive' },
      { key: 'savingsRate', label: 'Savings rate', value: 25, format: 'percent', tone: 'positive' },
      { key: 'topMover', label: 'Biggest climb', text: 'Travel', value: 6900, baseline: 4200, count: 9, format: 'currency', tone: 'negative' },
      { key: 'netWorth', label: 'Net worth', value: 96400, baseline: 81000, floor: 1928, format: 'currency', tone: 'positive' },
      { key: 'txCount', label: 'Transactions', value: 1284, format: 'number', tone: 'neutral' },
    ],
    months,
    topCategories: [
      { category: 'groceries', total: 12400, count: 212, share: 26 },
      { category: 'rent', total: 11000, count: 11, share: 23 },
      { category: 'travel', total: 6900, count: 9, share: 14 },
      { category: 'dining out', total: 5300, count: 88, share: 11 },
      { category: 'transport', total: 3100, count: 140, share: 6 },
    ],
    fingerprint: '0123456789abcdef',
    ...over,
  };
};

// Replaces fields on one tile, or drops the tile when given null.
export const withTile = (recap, key, change) => ({
  ...recap,
  tiles: recap.tiles.flatMap(t => t.key !== key ? [t] : change === null ? [] : [{ ...t, ...change }]),
});
