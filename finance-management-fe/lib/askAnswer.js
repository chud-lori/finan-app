// @ts-check
import { capitalizeFirst, formatDay, toCents } from '@/lib/format';

/**
 * @typedef {import('@/lib/api').AskFilter} AskFilter
 * @typedef {import('@/lib/api').AskAnswer} AskAnswer
 * @typedef {(amount: number) => string} FormatAmount
 */

const MAX_NAMED = 3;
const PERIODS = { this_month: 'This month', last_month: 'Last month', last_3_months: 'Last 3 months', last_12_months: 'Last 12 months', this_year: 'This year', all: 'All' };

const WORDING = {
  spending: { verb: 'spent', to: 'on', everything: '', biggest: 'biggest expense' },
  saving: { verb: 'put', to: 'into', everything: ' into savings', biggest: 'biggest amount saved' },
  income: { verb: 'received', to: 'from', everything: '', biggest: 'biggest income' },
};

/** @param {string[]} items @param {'conjunction' | 'disjunction'} type */
const list = (items, type) => new Intl.ListFormat('en-GB', { type }).format(items);

/** @param {string[]} names */
const nameCategories = (names) => (names.length > MAX_NAMED ? `${names.length} categories` : list(names, 'conjunction'));

/** @param {string[]} words */
const mention = (words) => `entries that mention ${list(words.map(w => `"${w}"`), 'disjunction')}`;

/** @param {number} count */
export const entriesLabel = (count) => `${count} ${count === 1 ? 'entry' : 'entries'}`;

// Without a time, a bare date is read as UTC and lands a day early west of Greenwich.
/** @param {string} ymd */
const day = (ymd) => formatDay(`${ymd}T00:00:00`, { year: true });

/** @param {{ from: string, to: string }} period */
export const formatPeriod = ({ from, to }) => (from === to ? day(from) : `${day(from)} to ${day(to)}`);

/** @param {import('@/lib/api').AskEntry} entry */
const nameEntry = (entry) => entry.description || capitalizeFirst(entry.category);

/** The answer in one sentence. @param {AskAnswer} answer @param {FormatAmount} formatAmount @returns {string} */
export const answerSentence = ({ filter, value, categories, entries, times = 1 }, formatAmount) => {
  if (value === null) return 'Nothing found.';
  const { verb, to, everything, biggest } = WORDING[filter.type];
  const about = filter.categories.length ? ` for ${nameCategories(filter.categories)}` : '';
  const only = filter.words.length ? `, counting only ${mention(filter.words)}` : '';
  const subject = (filter.categories.length ? ` ${to} ${nameCategories(filter.categories)}` : everything) + only;
  const amount = formatAmount(value);
  const [entry] = entries;

  switch (filter.measure) {
    case 'count': return `You have ${value} ${filter.type} ${value === 1 ? 'entry' : 'entries'}${about}${only}.`;
    case 'biggest': return times > 1
      ? `${nameEntry(entry)} was your ${biggest}${about}${only}: ${amount} each time, ${times} times.`
      : `${nameEntry(entry)} on ${formatDay(entry.time, { year: true })} was your ${biggest}${about}${only}: ${amount}.`;
    case 'latest': return `${formatDay(entry.time, { year: true })} was the last time you ${verb} money${subject}: ${nameEntry(entry)}, ${amount}.`;
    case 'top_category': return `You ${verb} the most ${to} ${categories[0].name}${only}: ${amount}.`;
    case 'average_per_month': return `On average, you ${verb} ${amount} a month${subject}.`;
    case 'average_per_purchase': return `On average, you ${verb} ${amount} each time${subject}.`;
    default: return `You ${verb} ${amount}${subject}.`;
  }
};

/** The biggest entry that is not a repeated payment, or null. @param {AskAnswer} answer @param {FormatAmount} formatAmount */
export const oneOffSentence = ({ oneOff }, formatAmount) => (oneOff
  ? `Biggest one that does not repeat: ${nameEntry(oneOff)} on ${formatDay(oneOff.time, { year: true })}, ${formatAmount(oneOff.amount)}.` : null);

/** What was searched, for an answer with nothing in it. @param {AskAnswer} answer */
export const searchedSentence = ({ filter, period }) => {
  const where = filter.categories.length ? nameCategories(filter.categories) : `all ${filter.type}`;
  return `Looked at ${where} from ${formatPeriod(period)}${filter.words.length ? `, for ${mention(filter.words)}` : ''}.`;
};

/** Both sides of a comparison, or null. @param {AskAnswer} answer @param {FormatAmount} formatAmount */
export const describeComparison = (answer, formatAmount) => {
  const { filter, compare } = answer;
  if (!compare) return null;
  // The latest entries or top categories of two periods can be about different things, so the totals are compared.
  const byTotal = filter.measure === 'latest' || filter.measure === 'top_category';
  const show = (/** @type {number} */ amount) => (filter.measure === 'count' ? entriesLabel(amount) : formatAmount(amount));
  const rows = [answer, compare].map(side => {
    const amount = byTotal ? side.total : side.value;
    return { dates: formatPeriod(side.period), amount, text: amount === null ? 'Nothing found' : show(amount) };
  });
  const [now, before] = rows;
  let difference = null;
  if (now.amount !== null && before.amount !== null) {
    const gap = toCents(now.amount - before.amount);
    const less = filter.measure === 'count' ? 'fewer' : 'less';
    difference = gap === 0 ? 'The same in both periods.' : `${show(Math.abs(gap))} ${gap > 0 ? 'more' : less} than ${before.dates}.`;
  }
  return { title: byTotal ? 'Totals compared' : 'Compared', rows, difference };
};

/** Says so when the server sent only some of the entries. @param {AskAnswer} answer */
export const partialNote = ({ filter, count, entries }) =>
  (count > entries.length ? `These are the ${entries.length} ${filter.measure === 'latest' ? 'newest' : 'biggest'} of ${count} entries.` : null);

/** @param {string} period */
const periodLabel = (period) => {
  const [from, to] = period.split('..');
  if (/^\d{4}-\d{2}-\d{2}$/.test(from)) return formatPeriod({ from, to: to || from });
  if (/^\d{4}-\d{2}$/.test(period)) return new Date(`${period}-01T00:00:00`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
  return capitalizeFirst(period.replaceAll('_', ' '));
};

/** The periods to choose from, with the current one added when it is not among them. @param {string} current */
export const periodOptions = (current) => {
  const options = Object.entries(PERIODS).map(([value, label]) => ({ value, label }));
  return current in PERIODS ? options : [{ value: current, label: periodLabel(current) }, ...options];
};

/** False for the last chip, because without it the answer would cover everything. @param {AskFilter} filter */
export const canRemoveChip = ({ categories, words }) => categories.length + words.length > 1;
