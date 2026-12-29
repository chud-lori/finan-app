const CURRENCY_LOCALE = {
  IDR: 'id-ID', USD: 'en-US', EUR: 'de-DE', GBP: 'en-GB',
  SGD: 'en-SG', MYR: 'ms-MY', JPY: 'ja-JP', CNY: 'zh-CN',
  AUD: 'en-AU', CAD: 'en-CA', THB: 'th-TH', PHP: 'en-PH',
  VND: 'vi-VN', KRW: 'ko-KR', INR: 'en-IN', BRL: 'pt-BR',
};

// The currencies a user can pick as their own.
export const CURRENCIES = ['IDR', 'USD', 'EUR', 'SGD', 'MYR', 'JPY', 'GBP', 'AUD', 'KRW', 'CNY'];

// 'dot' uses the currency's natural locale (id-ID → 5.000.000), 'comma' forces en-US (5,000,000)
const localeFor = (currency, numberFormat) =>
  numberFormat === 'comma' ? 'en-US' : CURRENCY_LOCALE[currency] ?? 'en-US';

// Rupiah has cents on paper only, so it is the one exception to the standard's digits.
const minorDigits = (currency) => currency === 'IDR' ? 0
  : new Intl.NumberFormat('en-US', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits;

// Cents show only when there are some: $12 and $12.50.
export const formatCurrency = (amount, currency = 'IDR', numberFormat = 'dot') =>
  new Intl.NumberFormat(localeFor(currency, numberFormat), {
    style: 'currency', currency, maximumFractionDigits: minorDigits(currency), trailingZeroDisplay: 'stripIfInteger',
  }).format(amount);

const decimalMark = (currency, numberFormat) =>
  new Intl.NumberFormat(localeFor(currency, numberFormat)).formatToParts(0.5).find(p => p.type === 'decimal').value;

/** @param {number} amount */
export const toCents = (amount) => Math.round(amount * 100) / 100;

export const hasCents = (currency) => minorDigits(currency) > 0;

export const amountInputMode = (currency) => hasCents(currency) ? 'decimal' : 'numeric';

/** Regroups an amount while it is being typed. Without cents in the currency, typed ones stay on screen only. */
export const formatAmountInput = (text, currency = 'IDR', numberFormat = 'dot') => {
  const group = (digits) => digits && new Intl.NumberFormat(localeFor(currency, numberFormat)).format(Number(digits));
  const mark = decimalMark(currency, numberFormat);

  // A phone keypad offers the separator of the phone's language, so a trailing one always means cents.
  const typed = hasCents(currency) && /[.,]$/.test(text) && !text.slice(0, -1).includes(mark) ? text.slice(0, -1) + mark : text;
  const [whole, ...rest] = typed.split(mark);
  const digits = whole.replace(/\D/g, '');
  if (!rest.length) return group(digits);
  return group(digits || '0') + mark + rest.join('').replace(/\D/g, '').slice(0, 2);
};

/** Where the caret goes once `text` is regrouped as `next`: after the same digits and decimal mark. */
export const amountCaret = (text, caret, next, currency = 'IDR', numberFormat = 'dot') => {
  if (caret === text.length) return next.length;
  const mark = decimalMark(currency, numberFormat);
  const counts = (char) => char === mark || /\d/.test(char);
  let left = [...text.slice(0, caret)].filter(counts).length;
  let at = 0;
  while (left > 0 && at < next.length) if (counts(next[at++])) left -= 1;
  return at;
};

// Whole thousands: 1.500 or 1,234,567. A lone separator before three digits groups, since cents never have three.
const GROUPED = /^([1-9]\d{0,2}[.,]\d{3}|\d+([.,])\d+(\2\d+)*\2\d{3,})$/;

/** The amount in a pasted text, read the way it was written, or null when it holds none. */
export const parsePastedAmount = (text, currency = 'IDR') => {
  const amount = text.replace(/[a-z]+\.?/gi, '').replace(/[^\d.,]/g, '').replace(/[.,]+$/, '');
  if (!amount) return null;
  const mark = GROUPED.test(amount) ? -1 : Math.max(amount.lastIndexOf('.'), amount.lastIndexOf(','));
  const whole = (mark < 0 ? amount : amount.slice(0, mark)).replace(/\D/g, '');
  const cents = mark < 0 || !hasCents(currency) ? '' : amount.slice(mark + 1);
  return toCents(Number(`${whole}.${cents}`));
};

/** A stored amount as formatAmountInput would have left it. */
export const amountToInput = (amount, currency = 'IDR', numberFormat = 'dot') => {
  const text = Number.isInteger(amount) ? String(amount) : amount.toFixed(minorDigits(currency));
  return formatAmountInput(text.replace('.', decimalMark(currency, numberFormat)), currency, numberFormat);
};

/** Reads back what formatAmountInput wrote. */
export const parseAmountInput = (text, currency = 'IDR', numberFormat = 'dot') => {
  const [whole, cents = ''] = text.split(decimalMark(currency, numberFormat));
  return Number(`${whole.replace(/\D/g, '')}.${hasCents(currency) ? cents : ''}`);
};

// A plain count, grouped the same way as the amounts beside it.
export const formatCount = (count, currency = 'IDR', numberFormat = 'dot') =>
  new Intl.NumberFormat(numberFormat === 'comma' ? 'en-US' : CURRENCY_LOCALE[currency] ?? 'en-US').format(count);

// The bare symbol, for prefixing an input the user is still typing into.
export const currencySymbol = (currency = 'IDR') => {
  const locale = CURRENCY_LOCALE[currency] ?? 'en-US';
  const parts = new Intl.NumberFormat(locale, { style: 'currency', currency, maximumFractionDigits: 0 }).formatToParts(0);
  return parts.find(part => part.type === 'currency')?.value ?? currency;
};

// One English format everywhere, day before month, whatever the browser's language is.
const DATE_LOCALE = 'en-GB';

/** 27 Dec, or 27 Dec 2026 */
export const formatDay = (date, { year = false } = {}) =>
  new Date(date).toLocaleDateString(DATE_LOCALE, { day: 'numeric', month: 'short', ...(year && { year: 'numeric' }) });

export const formatDate = (dateStr, timezone) => {
  const opts = {
    day: 'numeric', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
  };
  // Render in the zone it was recorded, not the viewer's.
  if (timezone) {
    try { opts.timeZone = timezone; } catch (_) {}
  }
  return new Intl.DateTimeFormat(DATE_LOCALE, opts).format(new Date(dateStr));
};

// Falls back to "Mon YYYY" past 30 days — an exact day count reads as noise beyond that.
export const timeAgo = (date) => {
  if (!date) return null;
  const secs = Math.floor((Date.now() - new Date(date)) / 1000);
  if (secs < 60)    return 'just now';
  if (secs < 3600)  return `${Math.floor(secs / 60)} minute${Math.floor(secs / 60) !== 1 ? 's' : ''} ago`;
  if (secs < 86400) return `${Math.floor(secs / 3600)} hour${Math.floor(secs / 3600) !== 1 ? 's' : ''} ago`;
  if (secs < 86400 * 30) return `${Math.floor(secs / 86400)} day${Math.floor(secs / 86400) !== 1 ? 's' : ''} ago`;
  return new Date(date).toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
};

export const toTitleCase = (str) =>
  str.replace(/\w\S*/g, w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase());

export const capitalizeFirst = (str) =>
  str ? str.charAt(0).toUpperCase() + str.slice(1) : str;

// "Biweekly" and "bimonthly" each mean two different things in English.
const CADENCE_PHRASE = { biweekly: 'every 2 weeks', bimonthly: 'every 2 months' };

// Given the measured gap, state it — a cadence bucket claims a schedule the spend may not keep.
export const cadenceLabel = (cadence, intervalDays) =>
  intervalDays > 0 ? `every ~${intervalDays} days` : (CADENCE_PHRASE[cadence] ?? cadence);

/** When a bill is due, counted in calendar days so that today stays today until midnight. `day` is YYYY-MM-DD. */
export const dueLabel = (day, now = new Date()) => {
  const [y, m, d] = day.split('-').map(Number);
  const days = Math.round((Date.UTC(y, m - 1, d) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000);
  if (days < 0)   return 'overdue';
  if (days === 0) return 'due today';
  if (days === 1) return 'due tomorrow';
  if (days <= 31) return `due in ${days}d`;
  return `due ${formatDay(new Date(y, m - 1, d))}`;
};

// A bill keeps its bucket name, which for a schedule it really holds reads better than a day
// count. The detector sends no name for a gap between two buckets, and then days are all there is.
export const billCadenceLabel = (cadence, intervalDays) =>
  cadence ? cadenceLabel(cadence) : cadenceLabel(null, intervalDays);

// Short axis label. Keeps one decimal, so 1,500 never reads as 2K.
export const compactAmount = (value) => {
  const abs = Math.abs(value);
  const [size, unit] = abs >= 1e9 ? [1e9, 'B'] : abs >= 1e6 ? [1e6, 'M'] : abs >= 1e3 ? [1e3, 'K'] : [1, ''];
  return `${value < 0 ? '−' : ''}${Math.round((abs / size) * 10) / 10}${unit}`;
};
