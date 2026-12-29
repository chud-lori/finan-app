// @ts-check
import { formatDay, hasCents, parsePastedAmount, toCents } from '@/lib/format';

/**
 * A field is null when the line is not clear about it, so the user can be asked.
 * `problem` says why the amount is empty.
 * @typedef {{ type: 'income' | 'expense' | null, description: string, amount: number | null, problem: 'missing' | 'unclear' | 'currency' | null,
 *   date: Date | null, dateUnread: boolean }} EntryLine
 */

const MONTHS = [
  'jan(?:uary|uari)?', 'feb(?:ruary|ruari)?', 'mar(?:ch|et)?', 'apr(?:il)?', 'may|mei', 'june?|juni', 'july?|juli',
  'aug(?:ust)?|agu(?:stus)?|ags', 'sept?(?:ember)?', 'oct(?:ober)?|okt(?:ober)?', 'nov(?:ember)?', 'dec(?:ember)?|des(?:ember)?',
];
// Sunday first, like Date#getDay. "minggu" alone is also a week, so it only counts after "hari".
const DAYS = ['sunday|ahad|hari minggu', 'monday|sen[ie]n', 'tuesday|selasa', 'wednesday|rabu', 'thursday|kamis', "friday|jum'?at", 'saturday|sabtu'];
const SHORT_DAYS = ['sun', 'mon', 'tues?', 'wed', 'thu(?:rs?)?', 'fri', 'sat'];
const ANY_DAY = DAYS.map((d, i) => `${d}|${SHORT_DAYS[i]}`);
const MONTH = MONTHS.join('|');
const DAY = '(\\d{1,2})(?:st|nd|rd|th)?';

const SCALES = /** @type {Record<string, number>} */ ({
  k: 1e3, rb: 1e3, ribu: 1e3, thousand: 1e3, jt: 1e6, juta: 1e6, million: 1e6, miliar: 1e9, milyar: 1e9,
});
const MONEY = /** @type {Record<string, string[]>} */ ({
  rp: ['IDR'], rupiah: ['IDR'], $: ['USD', 'SGD', 'AUD'], dollar: ['USD', 'SGD', 'AUD'], dollars: ['USD', 'SGD', 'AUD'], dolar: ['USD', 'SGD', 'AUD'],
  us$: ['USD'], s$: ['SGD'], a$: ['AUD'], '€': ['EUR'], euro: ['EUR'], euros: ['EUR'], '£': ['GBP'], '¥': ['JPY', 'CNY'], yen: ['JPY'], yuan: ['CNY'],
  '₩': ['KRW'], won: ['KRW'], rm: ['MYR'], ringgit: ['MYR'],
});
const SIGN = 'us\\$|s\\$|a\\$|[$€£¥₩]|rp\\.?|rm|idr|usd|eur|sgd|myr|jpy|gbp|aud|krw|cny';
const SCALE = Object.keys(SCALES).join('|');
const UNIT = `${SIGN}|rupiah|dollars?|dolar|euros?|yen|yuan|won|ringgit`;
const NUMBER = new RegExp(`\\s([-+]?)(?:(${SIGN})\\s?)?(\\d+(?:[.,]\\d+)*)(?:\\s?(${SCALE}))?(?:\\s?(${UNIT}))?(?:[.,]-)?[.,;!]*(?=\\s)`, 'giu');
// 25, 25.50, 1.200, 1,200,000 and 1.200,50, but not a version such as 1.2.3
const MONEY_SHAPE = /^(\d+|\d{1,3}([.,])\d{3}(?:\2\d{3})*(?:[.,]\d{1,2})?|\d+[.,]\d{1,2})$/;
const CENTS = /[.,]\d{1,2}$/;
// "2 x 8" and "2 kopi @15rb" need a sum, which is for the user to do.
const SUM = /\d[a-z]{0,4}\s*[x×*+]\s*\d|@\s*\d/i;
// After these a number is a time, a size, a place, a count or an account.
const NOT_MONEY_AFTER = /\s(?:at|for|to|size|no\.?|number|nomor|rek|rekening|jam|pukul|ukuran|buat|untuk|ke)$/i;
const YEAR = '(?:199\\d|20\\d\\d)';
const YEAR_AFTER = new RegExp(`\\s(?:${MONTH}|pajak|tax|stnk|tahun)$`, 'i');

const INCOME = 'gaji|gajiku|gajian|upah|salary|paycheck|payday|wages?|income|pendapatan|pemasukan|bonus|thr|honor|honorarium|dividends?|dividen'
  + '|bunga tabungan|refund|cashback|reimburse(?:d|ment)?|komisi|commission';
// "gaji" or "refund from the shop", while "gaji pembantu" and "refund fee" are money out.
const PLAIN_INCOME = new RegExp(`^\\s(?:${INCOME})\\s(?:(?:from|dari)\\s.*)?$`, 'i');
const MAYBE_INCOME = new RegExp(`\\s(?:${INCOME}|freelance|received|got|earned|sold|from|dari|terima|diterima|dapat|dapet|masuk|jual|transfer|tf|kiriman|dibayar|dikasih|\\+\\S*)(?=\\s)`, 'i');

/** @param {string} source */
const words = (source) => new RegExp(`\\s(?:${source})[.,;!]*(?=\\s)`, 'i');

/** @param {string} digits @param {string | undefined} scale @param {string} currency */
const readNumber = (digits, scale, currency) => {
  // A phone number, not money.
  if (/^0\d/.test(digits)) return null;
  if (scale) return /^\d+(?:[.,]\d{1,2})?$/.test(digits) ? toCents(Number(digits.replace(',', '.')) * SCALES[scale.toLowerCase()]) : null;
  // "Rp 12.50" is not an amount anyone pays, so it may well mean 12.500.
  if (!MONEY_SHAPE.test(digits) || (!hasCents(currency) && CENTS.test(digits) && !/[.,]0+$/.test(digits))) return null;
  return parsePastedAmount(digits, currency);
};

/** @param {string} text @param {string} currency @param {number} thisYear @returns {{ amount: number | null, problem: EntryLine['problem'], rest: string, plus: boolean }} */
const takeAmount = (text, currency, thisYear) => {
  const none = (/** @type {EntryLine['problem']} */ problem) => ({ amount: null, problem, rest: text, plus: false });
  if (!/\d/.test(text)) return none('missing');
  if (SUM.test(text)) return none('unclear');

  const rupiah = currency === 'IDR';
  const found = [...text.matchAll(NUMBER)].map((match) => {
    const [whole, plus, front, digits, scale, back] = match;
    const [before, after] = [text.slice(0, match.index), text.slice(match.index + whole.length)];
    const isYear = new RegExp(`^${YEAR}$`).test(digits) && (Math.abs(Number(digits) - thisYear) < 2 || YEAR_AFTER.test(before));
    const isAccount = /^\d{7,}$/.test(digits) && (hasCents(currency) || digits.length > 8);
    const amount = readNumber(digits, scale, currency) || null;
    return {
      at: match.index, end: match.index + whole.length, plus: plus === '+' && match.index === 0, before, after, amount, scale,
      sign: (front ?? back)?.toLowerCase().replace('.', ''),
      // Rupiah prices run in thousands: a smaller number counts things, or is short for thousands.
      notMoney: isYear || isAccount || amount === null || (rupiah && amount < 1000) || NOT_MONEY_AFTER.test(before) || /^\s[ap]m\s/i.test(after),
    };
  });

  const marked = found.filter(n => n.sign || n.scale);
  const possible = marked.length || !rupiah ? marked : found.filter(n => !n.notMoney);
  const only = possible.length === 1 ? possible[0] : !possible.length && found.length === 1 ? found[0] : null;
  if (!only) return none('unclear');
  const { sign, amount, plus, before, after } = only;
  if (sign && sign !== currency.toLowerCase() && !MONEY[sign]?.includes(currency)) return none('currency');
  if (amount === null || (!marked.length && only.notMoney)) return none('unclear');
  // Another number has to belong to the item: "2 kopi 25rb" and "iphone 15 $999", not "lunch $12 tip 5" or "4k tv 499".
  const ofItem = (/** @type {typeof found[number]} */ n) => n.at < only.at && (n.notMoney || (!rupiah && (n.at === 0 || n.end === only.at)));
  if (found.some(n => n !== only && !ofItem(n))) return none('unclear');
  return { amount, problem: null, plus, rest: `${after.trim() ? before : before.replace(/\s(?:for|seharga|sebesar|costs?|=|:)$/i, '')}${after}` };
};

/** @typedef {{ date: Date | null, dateUnread: boolean, unclear?: boolean, rest: string }} DateRead */

/** @param {string} text @param {Date} now @returns {DateRead} */
const takeDate = (text, now) => {
  const daysAgo = (/** @type {number} */ n) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - n);
  /** Null when the day does not exist or is still to come. @param {number} y @param {number} m @param {number} d */
  const past = (y, m, d) => {
    const date = new Date(y, m - 1, d);
    return date.getDate() === d && date <= now ? date : null;
  };
  // "31 dec" on 29 Dec is about to come, so going back a year would be a guess.
  const latest = (/** @type {Date | null | undefined} */ last, /** @type {Date} */ next) => {
    const ahead = (next.getTime() - now.getTime()) / 86400000;
    return !last || (ahead < 45 && ahead < (now.getTime() - last.getTime()) / 86400000) ? null : last;
  };
  const on = (/** @type {number} */ d, /** @type {number} */ m, /** @type {string | undefined} */ year) => {
    if (m < 1 || m > 12) return null;
    if (year) return past(Number(year.length === 2 ? `20${year}` : year), m, d);
    const thisYear = past(now.getFullYear(), m, d);
    return latest(thisYear ?? past(now.getFullYear() - 1, m, d), new Date(now.getFullYear() + (thisYear ? 1 : 0), m - 1, d));
  };
  const monthOf = (/** @type {string} */ name) => MONTHS.findIndex(m => new RegExp(`^(?:${m})$`, 'i').test(name)) + 1;
  const without = (/** @type {RegExpExecArray} */ match) => text.slice(0, match.index) + text.slice(match.index + match[0].length);
  const take = (/** @type {RegExpExecArray} */ match, /** @type {Date | null} */ date) => ({ date, dateUnread: !date, rest: without(match) });
  const leave = (dateUnread = true, unclear = false) => ({ date: null, dateUnread, unclear, rest: text });
  let match;

  if ((match = words('(?:the )?day before yesterday|kemarin (?:lusa|dulu)|lusa kemarin').exec(text))) return take(match, daysAgo(2));
  if ((match = words(`tomorrow|besok|lusa|next (?:${ANY_DAY.join('|')})|(?:${DAYS.join('|')}) depan`).exec(text))) return take(match, null);
  if ((match = words('(\\d{1,3}) (?:(?:days?|(weeks?)) ago|(?:hari|(minggu)) (?:yang |yg )?lalu)').exec(text))) return take(match, daysAgo(Number(match[1]) * (match[2] || match[3] ? 7 : 1)));
  if (words('(?:minggu|bulan|tahun) (?:lalu|kemarin|ini|depan)|(?:last|this|next) (?:week|weekend|month|year)').test(text)) return leave();

  for (const [i, name] of DAYS.entries()) {
    match = words(`(?:on |last |hari )(?:${ANY_DAY[i]})(?: (?:lalu|kemarin))?|(?:${name}) (?:lalu|kemarin)${i ? '' : '|hari minggu'}`).exec(text);
    // Without such a word only the end of the line will do: "ruby tuesday 40" and "sunday times 3" are names.
    const last = match ?? new RegExp(`\\s(?:${ANY_DAY[i]})[.,;!]*(?=\\s$)`, 'i').exec(text);
    if (last) return take(last, daysAgo((now.getDay() - i + 7) % 7 || 7));
  }

  if ((match = words('tadi mal[ae]m|semal[ae]m|last night|yesterday(?: (?:morning|afternoon|evening|night))?|(?:kemarin|kemaren|kmri?n)(?: (?:pagi|siang|sore|malam))?').exec(text))) return take(match, daysAgo(1));
  if ((match = words('today|tonight|this (?:morning|afternoon|evening)|hari ini|(?:pagi|siang|sore|malam) ini|tadi(?: (?:pagi|siang|sore))?|barusan').exec(text))) return take(match, daysAgo(0));

  const lead = '(?:(?:on|pada|tgl|tanggal) )?';
  if ((match = words(`${lead}(\\d{4})[/-](\\d{1,2})[/-](\\d{1,2})`).exec(text))) return take(match, on(Number(match[3]), Number(match[2]), match[1]));
  if ((match = words(`${lead}(\\d{1,2})([/.-])(\\d{1,2})\\2(\\d{4}|\\d{2})`).exec(text))) return take(match, on(Number(match[1]), Number(match[3]), match[4]));
  if ((match = words(`${lead}(\\d{1,2})/(\\d{1,2})`).exec(text))) {
    const [d, m] = [Number(match[1]), Number(match[2])];
    // "1/2 chicken" and "24/7 gym" are not dates, "50/50" cannot be one.
    const partOfItem = /^(?:1\/[234]|[23]\/[34]|24\/7)$/.test(`${d}/${m}`) && /^\s\p{L}/u.test(text.slice(match.index + match[0].length));
    if (!partOfItem && d <= 31 && m <= 31 && Math.min(d, m) <= 12) return take(match, on(d, m, undefined));
  }

  // "12 dec 28" is the 12th for 28 or the 28th for 12.
  const money = `(?!\\s(?:${SCALE}|${UNIT})\\s)`;
  if (new RegExp(`\\s\\d{1,2} (?:${MONTH}) \\d{1,2}(?:,? \\d{4})?[.,;!]*(?=\\s)${money}`, 'i').test(text)) return leave(true, true);
  if ((match = words(`${lead}${DAY} (${MONTH})(?:,? (${YEAR}))?`).exec(text))) return take(match, on(Number(match[1]), monthOf(match[2]), match[3]));
  if ((match = words(`${lead}(${MONTH}) ${DAY}(?:,? (${YEAR}))?`).exec(text))) {
    const rest = without(match);
    const atEdge = match.index === 0 || /^(?:\s(?:rp\.? ?)?\S*\d\S*(?: \p{L}+)?)?\s$/iu.test(text.slice(match.index + match[0].length));
    // "lunch with may 20": the only number is more likely the amount.
    return atEdge && (match[3] || /\d/.test(rest)) ? take(match, on(Number(match[2]), monthOf(match[1]), match[3])) : leave();
  }
  if ((match = words('(?:tgl|tanggal) (\\d{1,2})').exec(text))) {
    const day = Number(match[1]);
    const months = [-3, -2, -1, 0, 1, 2].map(n => new Date(now.getFullYear(), now.getMonth() + n, day)).filter(date => date.getDate() === day);
    const next = months.find(date => date > now);
    return take(match, next ? latest(months[months.indexOf(next) - 1], next) : null);
  }
  return leave(words(`${ANY_DAY.join('|')}|minggu|ago|lalu|\\d{1,2}(?:st|nd|rd|th)`).test(text));
};

/** Reads "lunch 12 yesterday" or "makan siang 25rb kemarin". `now` is on the user's own clock. @param {string} line @param {{ currency: string, now: Date }} options @returns {EntryLine} */
export const readEntryLine = (line, { currency, now }) => {
  const text = ` ${line.normalize('NFKC').replace(/\s+/g, ' ').trim()} `;
  const { date, dateUnread, unclear, rest } = takeDate(text, now);
  const { amount, problem, plus, rest: item } = unclear
    ? { amount: null, problem: /** @type {const} */ ('unclear'), plus: false, rest } : takeAmount(rest, currency, now.getFullYear());
  const type = plus || PLAIN_INCOME.test(item) ? 'income' : MAYBE_INCOME.test(item) ? null : 'expense';
  const description = item.replace(/^\s(?:(?:spent|paid) )?(?:on|for) /i, ' ').replace(/\s+/g, ' ').replace(/^[\s,;:=-]+|[\s,;:=-]+$/g, '');
  date?.setHours(now.getHours(), now.getMinutes(), 0, 0);
  return { type, description, amount, problem, date, dateUnread };
};

const AMOUNT_NOTES = {
  missing: () => 'No amount found, type it below.',
  unclear: () => 'Amount not clear, type it below.',
  currency: (/** @type {string | undefined} */ currency) => `Type the amount in ${currency} below.`,
};

/**
 * Says back what the form holds after a fill, so a misread line is noticed. `amount` is the formatted text.
 * @param {{ type: string, typeUnread?: boolean, amount: string | null, problem?: EntryLine['problem'], currency?: string,
 *   date: Date, dateUnread?: boolean, kept?: string[], category?: string | null }} form
 */
export const readBack = ({ type, typeUnread, amount, problem, currency, date, dateUnread, kept = [], category }) => {
  const way = type === 'income' ? 'in' : 'out';
  const day = `${date.toLocaleDateString('en-GB', { weekday: 'short' })} ${formatDay(date, { year: true })}`;
  const ask = [
    !amount && (problem ? AMOUNT_NOTES[problem](currency) : 'No amount yet, type it below.'),
    dateUnread && 'Date not clear, choose it below.',
  ].filter(Boolean);
  return [
    `${[typeUnread ? `Not clear if money in or out (set to ${way})` : `Money ${way}`, amount, day].filter(Boolean).join(', ')}.`,
    kept.length > 0 && `Kept your ${kept.join(', ')}.`,
    category && `Kept your category: ${category}.`,
    ...(ask.length ? ask : ['Check it, then add it.']),
  ].filter(Boolean).join(' ');
};
