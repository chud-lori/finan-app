// @ts-check

/**
 * @typedef {{ category: string, group: string, type: string, min: string, max: string }} Filters
 * @typedef {{ get(key: string): string|null }} SearchParamsLike
 * @typedef {{ key: string, label: string, value: string }} FilterChip
 * @typedef {{ tab: string, year: number, month: number }} Period
 * One ledger row as the transaction endpoint returns it, narrowed to the fields the charts read.
 * @typedef {{ type?: string, category?: string, amount?: number, time?: string, transaction_timezone?: string }} Txn
 */

export const FILTER_GROUPS = ['essential', 'discretionary', 'savings', 'social', 'income', 'other'];
export const FILTER_TYPES  = ['income', 'expense'];
export const VIEW_TABS     = ['Monthly', 'Yearly', 'Range'];

export const EMPTY_FILTERS = { category: '', group: '', type: '', min: '', max: '' };

const PARAM = { category: 'cat', group: 'grp', type: 'type', min: 'min', max: 'max' };

/** @param {SearchParamsLike|null|undefined} sp @param {string} key @returns {string} */
const read = (sp, key) => {
  const v = sp && typeof sp.get === 'function' ? sp.get(key) : null;
  return v == null ? '' : String(v);
};

/** @param {string|number|null|undefined} v @returns {string} */
const cleanNum = (v) => {
  const s = String(v ?? '').trim();
  if (!s) return '';
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? String(n) : '';
};

// "at least 0" excludes nothing, so it must not flip the page into filtered mode.
/** @param {string|number|null|undefined} v @returns {string} */
const cleanMin = (v) => {
  const s = cleanNum(v);
  return s && Number(s) > 0 ? s : '';
};

/** @param {SearchParamsLike|null|undefined} sp @returns {Filters} */
export function parseFilters(sp) {
  const group = read(sp, PARAM.group).toLowerCase();
  const type  = read(sp, PARAM.type).toLowerCase();
  return {
    category: read(sp, PARAM.category).trim().toLowerCase(),
    group:    FILTER_GROUPS.includes(group) ? group : '',
    type:     FILTER_TYPES.includes(type) ? type : '',
    min:      cleanMin(read(sp, PARAM.min)),
    max:      cleanNum(read(sp, PARAM.max)),
  };
}

// Only non-default values are serialised, so a pristine view has a clean URL.
/** @param {Partial<Filters>|null|undefined} filters @returns {Record<string, string>} */
export function filterParams(filters) {
  const f = { ...EMPTY_FILTERS, ...(filters || {}) };
  /** @type {Record<string, string>} */
  const out = {};
  if (f.category) out[PARAM.category] = String(f.category).trim().toLowerCase();
  if (FILTER_GROUPS.includes(f.group)) out[PARAM.group] = f.group;
  if (FILTER_TYPES.includes(f.type))   out[PARAM.type]  = f.type;
  if (cleanMin(f.min)) out[PARAM.min] = cleanMin(f.min);
  if (cleanNum(f.max)) out[PARAM.max] = cleanNum(f.max);
  return out;
}

/** @param {Partial<Filters>|null|undefined} filters */
export const hasActiveFilters = (filters) => Object.keys(filterParams(filters)).length > 0;

/** @param {Partial<Filters>|null|undefined} filters @param {(n: number) => string} [fmt] @returns {FilterChip[]} */
export function activeChips(filters, fmt = (n) => String(n)) {
  const f = { ...EMPTY_FILTERS, ...(filters || {}) };
  /** @type {FilterChip[]} */
  const chips = [];
  if (f.category) chips.push({ key: 'category', label: 'Category', value: f.category });
  if (f.group)    chips.push({ key: 'group',    label: 'Group',    value: f.group });
  if (f.type)     chips.push({ key: 'type',     label: 'Type',     value: f.type });
  const min = cleanMin(f.min), max = cleanNum(f.max);
  if (min && max)   chips.push({ key: 'amount', label: 'Amount', value: `${fmt(Number(min))} – ${fmt(Number(max))}` });
  else if (min)     chips.push({ key: 'amount', label: 'Amount', value: `≥ ${fmt(Number(min))}` });
  else if (max)     chips.push({ key: 'amount', label: 'Amount', value: `≤ ${fmt(Number(max))}` });
  return chips;
}

/** @param {Partial<Filters>|null|undefined} filters @param {string} key @returns {Filters} */
export function clearChip(filters, key) {
  const f = { ...EMPTY_FILTERS, ...(filters || {}) };
  if (key === 'amount') return { ...f, min: '', max: '' };
  return { ...f, [key]: '' };
}

/**
 * @param {Partial<Filters>|null|undefined} filters
 * @param {Record<string, string>} [groupOf] lowercased category name to spending group
 * @returns {(t: Txn|null|undefined) => boolean}
 */
export function makePredicate(filters, groupOf = {}) {
  const f   = { ...EMPTY_FILTERS, ...(filters || {}) };
  const min = cleanMin(f.min) === '' ? null : Number(cleanMin(f.min));
  const max = cleanNum(f.max) === '' ? null : Number(cleanNum(f.max));
  const cat = String(f.category || '').trim().toLowerCase();
  const grp = FILTER_GROUPS.includes(f.group) ? f.group : '';
  const typ = FILTER_TYPES.includes(f.type) ? f.type : '';

  return (t) => {
    if (!t) return false;
    if (typ && t.type !== typ) return false;
    const name = String(t.category ?? '').toLowerCase();
    if (cat && name !== cat) return false;
    if (grp && (groupOf[name] || 'other') !== grp) return false;
    const amt = Number(t.amount) || 0;
    if (min != null && amt < min) return false;
    if (max != null && amt > max) return false;
    return true;
  };
}

/** @param {Txn[]|null|undefined} txns @param {Partial<Filters>|null|undefined} filters @param {Record<string, string>} [groupOf] */
export const applyFilters = (txns, filters, groupOf) =>
  (txns || []).filter(makePredicate(filters, groupOf));

/** @type {Map<string, Intl.DateTimeFormat>} */
const fmtCache = new Map();
/** @param {string|null|undefined} tz @returns {Intl.DateTimeFormat} */
const monthFormatter = (tz) => {
  const key = tz || '';
  if (fmtCache.has(key)) return /** @type {Intl.DateTimeFormat} */ (fmtCache.get(key));
  /** @type {Intl.DateTimeFormatOptions} */
  const opts = { year: 'numeric', month: '2-digit' };
  let f;
  try {
    f = new Intl.DateTimeFormat('en-US', tz ? { ...opts, timeZone: tz } : opts);
  } catch {
    f = new Intl.DateTimeFormat('en-US', opts); // unknown zone → browser zone
  }
  fmtCache.set(key, f);
  return f;
};

// Bucket in the transaction's own recorded zone — the browser's would move a late-night charge a month.
/** @param {Txn|null|undefined} t @returns {string} */
export const monthKey = (t) => {
  const d = new Date(/** @type {string} */ (t?.time));
  if (Number.isNaN(d.getTime())) return '';
  const p = Object.fromEntries(
    monthFormatter(t?.transaction_timezone).formatToParts(d).map(x => [x.type, x.value]),
  );
  return p.year && p.month ? `${p.year}-${p.month}` : '';
};

/** @param {Txn|null|undefined} t @returns {number} */
export const monthIndex = (t) => {
  const mk = monthKey(t);
  return mk ? Number(mk.slice(5, 7)) - 1 : -1;
};

// Same row shape as the analytics endpoint, so the charts don't care where the numbers came from.
/** @param {Txn[]|null|undefined} txns @param {string} [kind] */
export function buildCategoryRows(txns, kind = 'expense') {
  /** @type {Map<string, { category: string, total: number, count: number, months: Set<string> }>} */
  const map = new Map();
  (txns || []).filter(t => t?.type === kind).forEach(t => {
    const name = t.category || 'uncategorized';
    let row = map.get(name);
    if (!row) { row = { category: name, total: 0, count: 0, months: new Set() }; map.set(name, row); }
    row.total += Number(t.amount) || 0;
    row.count += 1;
    const mk = monthKey(t);
    if (mk) row.months.add(mk);
  });
  return [...map.values()]
    .map(r => ({
      category:     r.category,
      total:        Math.round(r.total),
      count:        r.count,
      avgMonthly:   r.months.size ? Math.round(r.total / r.months.size) : 0,
      activeMonths: r.months.size,
    }))
    .sort((a, b) => b.total - a.total);
}

/** @param {Txn[]|null|undefined} txns */
export function buildMonthlyTotals(txns) {
  const rows = Array.from({ length: 12 }, (_, i) => ({ month: i + 1, income: 0, expense: 0 }));
  (txns || []).forEach(t => {
    const m = monthIndex(t);
    if (m < 0) return;
    const amt = Number(t.amount) || 0;
    if (t.type === 'income') rows[m].income += amt;
    else rows[m].expense += amt;
  });
  return rows.map(r => ({ ...r, income: Math.round(r.income), expense: Math.round(r.expense) }));
}

/** @param {Txn[]|null|undefined} txns @returns {{ income: number, expense: number }} */
export function buildPeriodStats(txns) {
  let income = 0, expense = 0;
  (txns || []).forEach(t => {
    const amt = Number(t?.amount) || 0;
    if (t?.type === 'income') income += amt; else expense += amt;
  });
  return { income: Math.round(income), expense: Math.round(expense) };
}

/** @param {{ group?: string, total: number }[]|null|undefined} categories */
export const savedIn = (categories) =>
  (categories ?? []).reduce((sum, c) => sum + (c.group === 'savings' ? c.total : 0), 0);

// null = render no number: a rate over a filtered subset is meaningless ("type = income" reads 100%).
/**
 * @param {{ income: number, expense: number }|null|undefined} stats
 * @param {Partial<Filters>|null|undefined} filters
 * @param {{ group?: string, total: number }[]|null|undefined} categories
 * @returns {number|null}
 */
export function savingsRateOf(stats, filters, categories) {
  if (hasActiveFilters(filters)) return null;
  if (!stats || !(stats.income > 0)) return null;
  // Money put into savings was kept, so it is not spending here.
  return Math.round(((stats.income - stats.expense + savedIn(categories)) / stats.income) * 100);
}

// A filtered view with nothing left is an explicit empty state, not a blank chart.
/** @param {Partial<Filters>|null|undefined} filters @param {unknown[]|null|undefined} rows */
export const isFilteredEmpty = (filters, rows) =>
  hasActiveFilters(filters) && (rows?.length ?? 0) === 0;

/** @param {number} n */
const pad = (n) => String(n).padStart(2, '0');

/** @param {string} tab @param {number} year @param {number} month @returns {[string, string]} */
export function periodBounds(tab, year, month) {
  if (tab === 'Monthly') {
    const last = new Date(year, month, 0).getDate();
    return [`${year}-${pad(month)}-01`, `${year}-${pad(month)}-${pad(last)}`];
  }
  return [`${year}-01-01`, `${year}-12-31`];
}

/**
 * @param {SearchParamsLike|null|undefined} sp
 * @param {Period} fallback
 * @returns {Period & { filters: Filters }}
 */
export function parseView(sp, fallback) {
  const tab = VIEW_TABS.find(t => t.toLowerCase() === read(sp, 'tab').toLowerCase()) || fallback.tab;
  const y   = parseInt(read(sp, 'y'), 10);
  const m   = parseInt(read(sp, 'm'), 10);
  return {
    tab,
    year:    Number.isInteger(y) && y >= 1970 && y <= 9999 ? y : fallback.year,
    month:   Number.isInteger(m) && m >= 1 && m <= 12 ? m : fallback.month,
    filters: parseFilters(sp),
  };
}

/** @param {{ tab?: string, year?: number, month?: number, filters?: Partial<Filters>|null }} view */
export function viewToSearch({ tab, year, month, filters }) {
  const qs = new URLSearchParams();
  if (tab) qs.set('tab', String(tab).toLowerCase());
  if (year) qs.set('y', String(year));
  if (tab === 'Monthly' && month) qs.set('m', String(month));
  Object.entries(filterParams(filters)).forEach(([k, v]) => qs.set(k, v));
  return qs.toString();
}
