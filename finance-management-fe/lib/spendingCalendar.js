// @ts-check
/**
 * A ledger row as the calendar reads it; `time` is `required: true` on the Transaction schema.
 * @typedef {{ id?: string, type?: string, category?: string, amount?: number,
 *   time: string|Date, transaction_timezone?: string }} CalendarTransaction
 * @typedef {{ day: number, key: string }} DayCell
 */

const WEEKDAYS_SUN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** @param {string} [weekStartsOn] @returns {string[]} */
export const weekdayLabels = (weekStartsOn = 'monday') =>
  weekStartsOn === 'sunday' ? WEEKDAYS_SUN : [...WEEKDAYS_SUN.slice(1), WEEKDAYS_SUN[0]];

/** @param {number} n @returns {string} */
const pad = (n) => String(n).padStart(2, '0');

/** @type {Map<string, Intl.DateTimeFormat>} */
const fmtCache = new Map();
/** @param {string} [tz] @returns {Intl.DateTimeFormat} */
const dateFormatter = (tz) => {
  const key = tz || '';
  if (fmtCache.has(key)) return /** @type {Intl.DateTimeFormat} */ (fmtCache.get(key));
  /** @type {Intl.DateTimeFormatOptions} */
  const opts = { year: 'numeric', month: '2-digit', day: '2-digit' };
  let f;
  try {
    f = new Intl.DateTimeFormat('en-US', tz ? { ...opts, timeZone: tz } : opts);
  } catch {
    f = new Intl.DateTimeFormat('en-US', opts);
  }
  fmtCache.set(key, f);
  return f;
};

// 'YYYY-MM-DD' as the clock in `tz` saw it — a 23:40 charge must not slide into the next day.
/** @param {string|number|Date} time @param {string} [tz] @returns {string|null} */
export const dayKey = (time, tz) => {
  const d = time instanceof Date ? time : new Date(time);
  if (Number.isNaN(d.getTime())) return null;
  const p = Object.fromEntries(dateFormatter(tz).formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}`;
};

/** @param {number} year @param {number} month @param {string} [weekStartsOn] @returns {Array<DayCell|null>} */
export const buildMonthGrid = (year, month, weekStartsOn = 'monday') => {
  const dow  = new Date(year, month - 1, 1).getDay(); // 0 = Sunday
  const lead = weekStartsOn === 'sunday' ? dow : (dow + 6) % 7;
  const days = new Date(year, month, 0).getDate();

  /** @type {Array<DayCell|null>} */
  const cells = Array.from({ length: lead }, () => null);
  for (let d = 1; d <= days; d++) cells.push({ day: d, key: `${year}-${pad(month)}-${pad(d)}` });
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
};

// Excludes savings-group outflow — moving cash to savings is not spending.
/**
 * @param {CalendarTransaction[]} [transactions]
 * @param {{ yearMonth?: string, savingsCategories?: string[] }} [options]
 * @returns {{ byDay: Record<string, number>, total: number, max: number, activeDays: number }}
 */
export const buildDailySpend = (transactions = [], { yearMonth, savingsCategories = [] } = {}) => {
  const savings = new Set([...savingsCategories].map((c) => String(c).toLowerCase()));
  /** @type {Record<string, number>} */
  const byDay = {};
  let total = 0;

  for (const t of transactions) {
    if (!t || t.type !== 'expense') continue;
    if (savings.has(String(t.category ?? '').toLowerCase())) continue;
    const key = dayKey(t.time, t.transaction_timezone);
    if (!key) continue;
    if (yearMonth && key.slice(0, 7) !== yearMonth) continue;
    const amount = Number(t.amount) || 0;
    byDay[key] = (byDay[key] ?? 0) + amount;
    total += amount;
  }

  const values = Object.values(byDay);
  return {
    byDay,
    total,
    max: values.reduce((m, v) => (v > m ? v : m), 0),
    activeDays: values.filter((v) => v > 0).length,
  };
};

// Income included: the drill-down shows the day as it happened, not just what fed the heat.
/** @param {CalendarTransaction[]} [transactions] @returns {Record<string, CalendarTransaction[]>} */
export const groupTransactionsByDay = (transactions = []) => {
  /** @type {Record<string, CalendarTransaction[]>} */
  const byDay = {};
  for (const t of transactions) {
    if (!t) continue;
    const key = dayKey(t.time, t.transaction_timezone);
    if (!key) continue;
    (byDay[key] ??= []).push(t);
  }
  for (const list of Object.values(byDay)) list.sort((a, b) => new Date(a.time).getTime() - new Date(b.time).getTime());
  return byDay;
};

// 0 = no spend, 1-4 = quartiles of the month's own maximum.
/** @param {number} amount @param {number} max @returns {number} */
export const intensityLevel = (amount, max) => {
  if (!(amount > 0) || !(max > 0)) return 0;
  const ratio = amount / max;
  if (ratio <= 0.25) return 1;
  if (ratio <= 0.5)  return 2;
  if (ratio <= 0.75) return 3;
  return 4;
};

// The server bounds in the browser's zone but rows bucket in their own, so pad two days each end.
const PAD_DAYS = 2;
const DAY_MS = 86_400_000;
/** @param {number} ms @returns {string} */
const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10);

/** @param {number} year @param {number} month @returns {{ start: string, end: string }} */
export const monthFetchRange = (year, month) => ({
  start: isoDay(Date.UTC(year, month - 1, 1) - PAD_DAYS * DAY_MS),
  end:   isoDay(Date.UTC(year, month, 0) + PAD_DAYS * DAY_MS),
});

// Both requests must land — without the savings list the calendar would paint a transfer as the darkest day.
/**
 * @param {PromiseSettledResult<any>|undefined} rangeResult
 * @param {PromiseSettledResult<string[]>|undefined} groupResult
 * @returns {{ txns: CalendarTransaction[], savings: string[], error: string }}
 */
export const resolveCalendarState = (rangeResult, groupResult) => {
  if (rangeResult?.status !== 'fulfilled') {
    return { txns: [], savings: [], error: rangeResult?.reason?.message || 'Could not load daily spending.' };
  }
  if (groupResult?.status !== 'fulfilled') {
    return {
      txns: [], savings: [],
      error: 'Could not load your savings categories — daily totals would count transfers to savings as spending.',
    };
  }
  return {
    txns:    rangeResult.value?.data?.transactions ?? [],
    savings: Array.isArray(groupResult.value) ? groupResult.value : [],
    error:   '',
  };
};
