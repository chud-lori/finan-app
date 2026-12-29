// @ts-check
import { hasCents, parsePastedAmount, toCents } from '@/lib/format';

/**
 * `problem` says why the amount is empty. `dateUnread` is true when the line had a date that cannot be used.
 * @typedef {{ income: boolean, description: string, amount: number | null, date: Date | null,
 *   problem: 'missing' | 'unclear' | 'currency' | null, dateUnread: boolean }} EntryLine
 */

const MONTHS = [
  'jan(?:uary|uari)?', 'feb(?:ruary|ruari)?', 'mar(?:ch|et)?', 'apr(?:il)?', 'may|mei', 'june?|juni', 'july?|juli',
  'aug(?:ust)?|agu(?:stus)?|ags', 'sept?(?:ember)?', 'oct(?:ober)?|okt(?:ober)?', 'nov(?:ember)?', 'dec(?:ember)?|des(?:ember)?',
];
// Sunday first, like Date#getDay.
const DAYS = ['sunday|minggu|ahad', 'monday|senin', 'tuesday|selasa', 'wednesday|rabu', 'thursday|kamis', "friday|jum'?at", 'saturday|sabtu'];
const SHORT_DAYS = ['sun', 'mon', 'tues?', 'wed', 'thu(?:rs?)?', 'fri', 'sat'];
const ANY_DAY = DAYS.map((d, i) => `${d}|${SHORT_DAYS[i]}`);

const month = MONTHS.join('|');
const day = '(\\d{1,2})(?:st|nd|rd|th)?';

const SCALES = /** @type {Record<string, number>} */ ({
  k: 1e3, rb: 1e3, ribu: 1e3, thousand: 1e3, jt: 1e6, juta: 1e6, million: 1e6, miliar: 1e9, milyar: 1e9,
});
const MONEY = /** @type {Record<string, string[]>} */ ({
  rp: ['IDR'], rupiah: ['IDR'], $: ['USD', 'SGD', 'AUD'], dollar: ['USD', 'SGD', 'AUD'], dollars: ['USD', 'SGD', 'AUD'], dolar: ['USD', 'SGD', 'AUD'],
  us$: ['USD'], s$: ['SGD'], a$: ['AUD'], '€': ['EUR'], euro: ['EUR'], euros: ['EUR'], '£': ['GBP'], '¥': ['JPY', 'CNY'], yen: ['JPY'], yuan: ['CNY'],
  '₩': ['KRW'], won: ['KRW'], rm: ['MYR'], ringgit: ['MYR'],
});
const SIGN = 'us\\$|s\\$|a\\$|[$€£¥₩]|rp\\.?|rm|idr|usd|eur|sgd|myr|jpy|gbp|aud|krw|cny';
const NUMBER = new RegExp(
  `\\s[-+]?(?:(${SIGN})\\s?)?(\\d+(?:[.,]\\d+)*)(?:\\s?(${Object.keys(SCALES).join('|')}))?(?:\\s?(${SIGN}|rupiah|dollars?|dolar|euros?|yen|yuan|won|ringgit))?(?:[.,]-)?[.,;!]*(?=\\s)`, 'giu');
// 25, 25.50, 1.200, 1,200,000 and 1.200,50, but not a version such as 1.2.3
const MONEY_SHAPE = /^(\d+|\d{1,3}([.,])\d{3}(?:\2\d{3})*(?:[.,]\d{1,2})?|\d+[.,]\d{1,2})$/;
const CENTS = /[.,]\d{1,2}$/;
// "2 x 8" and "2 kopi @15rb" need a sum, which is for the user to do.
const SUM = /\d[a-z]{0,4}\s*[x×*+]\s*\d|@\s*\d/i;

const INCOME = /\s(?:gaji|gajian|upah|salary|wages?|payday|income|pendapatan|bonus|thr|freelance|honor|honorarium|dividends?|dividen|commission|komisi|refund|cashback|reimburse(?:d|ment)?|received|got paid|diterima|terima(?!\s+kasih)|bunga tabungan)(?=\s)/i;
const PAID_TO_OTHERS = /^\s(?:pay|bayar|give|gave|kasih|beri|bagi)\s|\s(?:pembantu|art|tukang|sopir|supir|karyawan|maid|nanny|keponakan)(?=\s)/i;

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

/** @param {string} text @param {string} currency @returns {{ amount: number | null, problem: EntryLine['problem'], rest: string }} */
const takeAmount = (text, currency) => {
  const none = (/** @type {EntryLine['problem']} */ problem) => ({ amount: null, problem, rest: text });
  if (!/\d/.test(text)) return none('missing');
  if (SUM.test(text)) return none('unclear');

  const found = [...text.matchAll(NUMBER)].map((match) => {
    const [whole, before, digits, scale, after] = match;
    const end = match.index + whole.length;
    return {
      start: match.index, end, digits, scale, sign: (before ?? after)?.toLowerCase().replace('.', ''),
      amount: readNumber(digits, scale, currency) || null, last: !text.slice(end).trim(),
    };
  });
  const take = (/** @type {typeof found[number]} */ { start, end, amount, last }) => {
    const before = last ? text.slice(0, start).replace(/\s(?:for|seharga|sebesar|costs?|=|:)$/i, '') : text.slice(0, start);
    return { amount, problem: null, rest: `${before}${text.slice(end)}` };
  };

  const marked = found.filter(n => n.sign || n.scale);
  if (marked.length > 1) return none('unclear');
  if (marked.length) {
    const [only] = marked;
    const { sign } = only;
    if (sign && sign !== currency.toLowerCase() && !MONEY[sign]?.includes(currency)) return none('currency');
    // "4k tv 499": this k belongs to the item.
    const itemHasK = !sign && only.scale?.toLowerCase() === 'k' && found.at(-1) !== only;
    return only.amount === null || itemHasK ? none('unclear') : take(only);
  }

  // Nothing costs less than 100 rupiah, so a small number there counts things or is short for thousands.
  const plain = found.filter(n => n.amount !== null && !(currency === 'IDR' && n.amount < 100));
  const last = plain.at(-1);
  if (!last) return none('unclear');
  const amount = Number(last.amount);
  if (plain.length > 1) {
    // "2 coffees 8" and "iphone 15 999": the last number, when no other one is bigger.
    const clear = last.last && (CENTS.test(last.digits) || plain.every(n => Number(n.amount) <= amount));
    return clear ? take(last) : none('unclear');
  }
  // "2 coffees" counts, while "12 for lunch", "12.50 lunch" and "900 rent" do not.
  const clear = last.last || amount >= 100 || CENTS.test(last.digits) || /^\s(?:on|for|from|buat|untuk|dari)\s/i.test(text.slice(last.end));
  return clear ? take(last) : none('unclear');
};

/** @param {string} text @param {Date} now @returns {{ date: Date | null, dateUnread: boolean, rest: string }} */
const takeDate = (text, now) => {
  const daysAgo = (/** @type {number} */ n) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - n);
  const on = (/** @type {number} */ d, /** @type {number} */ m, /** @type {string | undefined} */ year) => {
    const at = (/** @type {number} */ y) => {
      const date = new Date(y, m - 1, d);
      return date.getMonth() === m - 1 && date.getDate() === d && date <= now ? date : null;
    };
    if (year) return at(Number(year.length === 2 ? `20${year}` : year));
    return at(now.getFullYear()) ?? at(now.getFullYear() - 1);
  };
  /** @type {(match: RegExpExecArray, date: Date | null) => ReturnType<typeof takeDate>} */
  const take = (match, date) => ({ date, dateUnread: !date, rest: text.slice(0, match.index) + text.slice(match.index + match[0].length) });
  let match;

  if ((match = words(`tomorrow|besok|lusa|next (?:${ANY_DAY.join('|')})|(?:${DAYS.join('|')}) depan`).exec(text))
    && !/kemarin lusa/i.test(text)) return take(match, null);
  if ((match = words('(\\d{1,3}) (?:(days?|weeks?) ago|(hari|minggu) (?:yang |yg )?lalu)').exec(text))) {
    return take(match, daysAgo(Number(match[1]) * (/^(?:week|minggu)/i.test(match[2] ?? match[3]) ? 7 : 1)));
  }
  if ((match = words('(?:the )?day before yesterday|kemarin (?:lusa|dulu)').exec(text))) return take(match, daysAgo(2));

  // A bare weekday counts only at the start or the end: "black friday shoes" is not a date.
  const end = '(?=(?:\\s(?:rp\\.? ?)?\\S*\\d\\S*(?: (?:ribu|rb|k|jt|juta))?)?\\s*$)';
  for (const [i, name] of DAYS.entries()) {
    match = words(`(?:on |last |hari )(?:${ANY_DAY[i]})(?: (?:lalu|kemarin))?|(?:${name}) (?:lalu|kemarin)`).exec(text)
      ?? new RegExp(`\\s(?:${ANY_DAY[i]})[.,;!]*${end}`, 'i').exec(text)
      ?? new RegExp(`^\\s(?:${name})[.,;!]*(?=\\s)`, 'i').exec(text);
    if (!match) continue;
    // "minggu" is also a week, "malam minggu" is Saturday night, and markets are named after days.
    const alone = !/\s(?:pasar|malam)$/i.test(text.slice(0, match.index));
    const week = /^\s(?:hari )?minggu lalu/i.test(match[0]) || (/minggu$/i.test(match[0]) && /^\s(?:ini|depan)\s/i.test(text.slice(match.index + match[0].length)));
    if (alone && !week) return take(match, daysAgo((now.getDay() - i + 7) % 7 || 7));
  }

  if ((match = words('tadi malam|semalam|last night|yesterday(?: (?:morning|afternoon|evening|night))?|(?:kemarin|kemaren|kmrn)(?: (?:pagi|siang|sore|malam))?').exec(text))) return take(match, daysAgo(1));
  if ((match = words('today|tonight|this (?:morning|afternoon|evening)|hari ini|(?:pagi|siang|sore|malam) ini|tadi(?: (?:pagi|siang|sore))?|barusan').exec(text))) return take(match, daysAgo(0));

  const lead = '(?:(?:on|pada|tgl|tanggal) )?';
  if ((match = words(`${lead}(\\d{4})-(\\d{1,2})-(\\d{1,2})`).exec(text))) return take(match, on(Number(match[3]), Number(match[2]), match[1]));
  if ((match = words(`${lead}(\\d{1,2})([/.-])(\\d{1,2})\\2(\\d{4}|\\d{2})`).exec(text))) return take(match, on(Number(match[1]), Number(match[3]), match[4]));
  if ((match = words(`${lead}(\\d{1,2})/(\\d{1,2})`).exec(text))) {
    const [d, m] = [Number(match[1]), Number(match[2])];
    // "1/2 chicken" and "24/7 gym" are not dates, "50/50" cannot be one.
    const partOfItem = /^(?:1\/[234]|[23]\/[34]|24\/7)$/.test(`${d}/${m}`) && /^\s\p{L}/u.test(text.slice(match.index + match[0].length));
    if (!partOfItem && d <= 31 && m <= 31 && Math.min(d, m) <= 12) return take(match, on(d, m, undefined));
  }
  match = words(`${lead}${day} (${month})(?: (\\d{4}))?`).exec(text);
  const monthFirst = match ? null : words(`${lead}(${month}) ${day}(?: (\\d{4}))?`).exec(text);
  const named = match ?? monthFirst;
  if (named) {
    const [d, name, year] = match ? [named[1], named[2], named[3]] : [named[2], named[1], named[3]];
    // "parkir 12 des 2000" can be 2,000 rupiah, so only a recent number is a year.
    const isYear = Boolean(year) && Number(year) > now.getFullYear() - 10 && Number(year) <= now.getFullYear() + 1;
    if (year && !isYear) named[0] = named[0].replace(new RegExp(`\\s${year}[.,;!]*$`), '');
    const at = MONTHS.findIndex(m => new RegExp(`^(?:${m})$`, 'i').test(name)) + 1;
    if (Number(d) >= 1 && Number(d) <= 31) return take(named, on(Number(d), at, isYear ? year : undefined));
  }
  return { date: null, dateUnread: false, rest: text };
};

/** Reads "lunch 12 yesterday" or "makan siang 25rb kemarin". `now` is on the user's own clock. @param {string} line @param {{ currency: string, now: Date }} options @returns {EntryLine} */
export const readEntryLine = (line, { currency, now }) => {
  const text = ` ${line.normalize('NFKC').replace(/\s+/g, ' ').trim()} `;
  const { date, dateUnread, rest } = takeDate(text, now);
  const { amount, problem, rest: item } = takeAmount(rest, currency);
  const income = INCOME.test(item) && !PAID_TO_OTHERS.test(item);
  const description = item.replace(/^\s(?:(?:spent|paid) )?(?:on|for) /i, ' ').replace(/\s+/g, ' ').replace(/^[\s,;:=-]+|[\s,;:=-]+$/g, '');
  if (date) date.setHours(now.getHours(), now.getMinutes(), 0, 0);
  return { income, description, amount, date, problem, dateUnread };
};

const asWords = (/** @type {string} */ text) => ` ${text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;

/** The longest of the user's categories that is named in the text. @param {string} text @param {string[]} categories */
export const categoryInText = (text, categories) =>
  categories.filter(c => asWords(c).trim() && asWords(text).includes(asWords(c))).sort((a, b) => b.length - a.length)[0];
