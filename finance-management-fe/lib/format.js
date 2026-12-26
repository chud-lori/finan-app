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

// A finished amount in either style, 1,234.56 or 1.234,56, grouped or not. Typing never leaves the other style behind.
const PASTED = /^(\d{1,3}(?:([.,])\d{3})+(?!\2)|\d{4,})[.,](\d{1,2})$/;

/** Regroups an amount while it is being typed or pasted. */
export const formatAmountInput = (text, currency = 'IDR', numberFormat = 'dot') => {
  const group = (digits) => digits && new Intl.NumberFormat(localeFor(currency, numberFormat)).format(Number(digits));
  const places = minorDigits(currency);
  const mark = decimalMark(currency, numberFormat);

  const pasted = PASTED.exec(text.replace(/[^\d.,]/g, '').replace(/^[.,]+/, ''));
  if (pasted) return group(pasted[1].replace(/\D/g, '')) + (places ? mark + pasted[3] : '');
  if (!places) return group(text.replace(/\D/g, ''));

  // A phone keypad offers the separator of the phone's language, so a trailing one always means cents.
  const typed = /[.,]$/.test(text) && !text.slice(0, -1).includes(mark) ? text.slice(0, -1) + mark : text;
  const [whole, ...rest] = typed.split(mark);
  const digits = whole.replace(/\D/g, '');
  if (!rest.length) return group(digits);
  return group(digits || '0') + mark + rest.join('').replace(/\D/g, '').slice(0, places);
};

/** A stored amount as formatAmountInput would have left it. */
export const amountToInput = (amount, currency = 'IDR', numberFormat = 'dot') => {
  const text = Number.isInteger(amount) ? String(amount) : amount.toFixed(minorDigits(currency));
  return formatAmountInput(text.replace('.', decimalMark(currency, numberFormat)), currency, numberFormat);
};

/** Reads back what formatAmountInput wrote. */
export const parseAmountInput = (text, currency = 'IDR', numberFormat = 'dot') => {
  if (!minorDigits(currency)) return Number(text.replace(/\D/g, ''));
  const [whole, cents = ''] = text.split(decimalMark(currency, numberFormat));
  return Number(`${whole.replace(/\D/g, '')}.${cents}`);
};

// A plain count, grouped the same way as the amounts beside it.
export const formatCount = (count, currency = 'IDR', numberFormat = 'dot') =>
  new Intl.NumberFormat(numberFormat === 'comma' ? 'en-US' : CURRENCY_LOCALE[currency] ?? 'en-US').format(count);

// Prefer formatCurrency via the CurrencyContext hook.
export const formatIDR = (amount) => formatCurrency(amount, 'IDR');

// The bare symbol, for prefixing an input the user is still typing into.
export const currencySymbol = (currency = 'IDR') => {
  const locale = CURRENCY_LOCALE[currency] ?? 'en-US';
  const parts = new Intl.NumberFormat(locale, { style: 'currency', currency, maximumFractionDigits: 0 }).formatToParts(0);
  return parts.find(part => part.type === 'currency')?.value ?? currency;
};

export const formatDate = (dateStr, timezone) => {
  const opts = {
    day: 'numeric', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
  };
  // Render in the zone it was recorded, not the viewer's.
  if (timezone) {
    try { opts.timeZone = timezone; } catch (_) {}
  }
  return new Intl.DateTimeFormat('id-ID', opts).format(new Date(dateStr));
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

// A bill keeps its bucket name, which for a schedule it really holds reads better than a day
// count. The detector sends no name for a gap between two buckets, and then days are all there is.
export const billCadenceLabel = (cadence, intervalDays) =>
  cadence ? cadenceLabel(cadence) : cadenceLabel(null, intervalDays);
