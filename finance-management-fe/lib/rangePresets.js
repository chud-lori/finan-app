// @ts-check

// The server reads these as local days, and toISOString() would give the UTC day.
/** @param {Date} date */
export const localDay = (date) => date.toLocaleDateString('sv');

/** @param {string} label @param {(year: number, month: number, day: number) => Date} startOf */
const preset = (label, startOf) => ({
  label,
  range: (now = new Date()) => [startOf(now.getFullYear(), now.getMonth(), now.getDate()), now].map(localDay),
});

export const RANGE_PRESETS = [
  preset('Last 7 days',   (y, m, d) => new Date(y, m, d - 6)),
  preset('Last 30 days',  (y, m, d) => new Date(y, m, d - 29)),
  preset('This month',    (y, m) => new Date(y, m, 1)),
  preset('Last 3 months', (y, m) => new Date(y, m - 3, 1)),
  preset('This year',     (y) => new Date(y, 0, 1)),
];
