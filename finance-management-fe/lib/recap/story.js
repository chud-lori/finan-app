// @ts-check
import { capitalizeFirst } from '../format';
import { clamp } from './motion';
import { CHAPTERS } from './chapters/index';
import { plural, setApart } from './wording';

/** @typedef {import('./types').Story} Story
 *  @typedef {{ yearMonth: string, label?: string, income: number, expense: number }} PayloadMonth
 *  @typedef {{ category: string, total: number }} PayloadCategory
 *  @typedef {{ key: string, monthsAhead: number, low: number, high: number, leavesOut: string|null }} PayloadLabel
 *  @typedef {{ income: number, expense: number, kept: number, txCount: number, longestRun: number,
 *    otherSpending: number, mostRecorded: { category: string, count: number }|null,
 *    standout: { yearMonth: string, amount: number, usual: number,
 *      cause: { category: string, amount: number }|null }|null,
 *    invested: { amount: number, categories: PayloadCategory[] }|null,
 *    netWorth: { start: number|null, end: number }|null,
 *    projects: Array<{ name: string, spent: number, count: number, budget: number|null }>,
 *    goals: Array<{ name: string, saved: number, target: number, reached: boolean }>,
 *    prior: { year: number, income: number, expense: number, months: PayloadMonth[],
 *      topCategories: PayloadCategory[] }|null,
 *    label: PayloadLabel|null }} PayloadStory
 *  @typedef {{ available: boolean, year: number, inProgress: boolean, months: PayloadMonth[],
 *    topCategories: PayloadCategory[], story?: PayloadStory|null }} YearRecap
 *  @typedef {{ formatAmount: (value: number) => string, formatCount: (value: number) => string,
 *    amounts?: boolean }} StoryOptions */

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

// A category below this share of the screen is too thin to carry its name.
const THINNEST = 0.035;

const nameOf = (/** @type {string} */ category) => setApart(capitalizeFirst(category));

/** @param {number[]} values */
const total = (values) => values.reduce((sum, value) => sum + value, 0);

/** @param {string} yearMonth */
const monthIndex = (yearMonth) => Number(yearMonth.slice(5, 7)) - 1;

/** @param {string} yearMonth */
export const monthName = (yearMonth) => MONTHS[monthIndex(yearMonth)];

// "January to March, May": a gap in the year stays visible instead of being spanned.
/** @param {string[]} yearMonths */
export const describeCoverage = (yearMonths) => {
  /** @type {number[][]} */
  const runs = [];
  for (const month of yearMonths.map(monthIndex).sort((a, b) => a - b)) {
    const run = runs[runs.length - 1];
    if (run && run[run.length - 1] === month - 1) run.push(month);
    else runs.push([month]);
  }
  return runs
    .map(run => run.length === 1 ? MONTHS[run[0]] : `${MONTHS[run[0]]} to ${MONTHS[run[run.length - 1]]}`)
    .join(', ');
};

// The answer and two other expensive months, far enough apart to be tapped.
/** @param {number[]} spending @param {number} answer */
export const guessOptions = (spending, answer) => {
  const ranked = spending.map((_, i) => i).filter(i => i !== answer).sort((a, b) => spending[b] - spending[a]);
  const chosen = [answer];
  for (let gap = Math.max(1, Math.floor((spending.length + 1) / 4)); gap > 0; gap--) {
    for (const month of ranked) {
      if (chosen.length < 3 && chosen.every(other => Math.abs(other - month) >= gap)) chosen.push(month);
    }
  }
  return chosen.sort((a, b) => a - b);
};

/** @param {YearRecap} recap @param {PayloadStory} story */
const splitSpending = ({ topCategories }, { income, expense, mostRecorded }) => {
  const whole = Math.max(income, expense);
  const named = topCategories.filter(c => c.total > 0);
  const categories = named
    .filter(({ total: amount }, i) => i === 0 || amount / whole >= THINNEST)
    .slice(0, 5)
    .map(({ category, total: amount }) => ({
      name: nameOf(category),
      amount,
      count: mostRecorded?.category === category ? mostRecorded.count : null,
    }));
  const left = expense - total(categories.map(c => c.amount));
  // Every total is rounded by itself, so a unit or two can be left over when nothing else was bought.
  const onlyRounding = categories.length === named.length && left <= named.length;
  return { categories, rest: onlyRounding ? 0 : Math.max(0, left) };
};

/** @param {YearRecap} recap @param {PayloadStory} story @returns {Story['standout']} */
const findStandout = ({ months }, { standout }) => {
  if (!standout) return null;
  const index = months.findIndex(m => m.yearMonth === standout.yearMonth);
  if (index < 0) return null;
  const { amount, usual, cause } = standout;
  return {
    index, amount, usual,
    name: monthName(standout.yearMonth),
    times: usual > 0 ? amount / usual : null,
    cause: cause && { name: setApart(cause.category), amount: Math.min(cause.amount, amount) },
  };
};

/** @param {PayloadStory['invested']} invested */
const nameInvested = (invested) => {
  if (!invested || !(invested.amount > 0)) return null;
  const { amount, categories } = invested;
  return { amount, name: categories.length === 1 ? nameOf(categories[0].category) : 'savings and investments' };
};

/** @param {YearRecap} recap @param {PayloadStory} story @returns {Story['prior']} */
const comparePrior = ({ months, topCategories }, { prior }) => {
  if (!prior || prior.months.length !== months.length) return null;
  const before = new Map(prior.topCategories.map(c => [c.category, c.total]));
  const moved = topCategories
    .flatMap(({ category, total: to }) => {
      const from = before.get(category);
      return from == null ? [] : [{ name: nameOf(category), from, to }];
    })
    .sort((a, b) => Math.abs(b.to - b.from) - Math.abs(a.to - a.from))[0];
  return {
    year: prior.year,
    income: prior.income,
    expense: prior.expense,
    months: prior.months.map(m => m.expense),
    moved: moved && moved.to !== moved.from ? moved : null,
  };
};

const LABEL_NAMES = new Map([
  ['steady_saver', ['Steady', 'Saver']],
  ['regular_saver', ['Regular', 'Saver']],
  ['careful_recorder', ['Careful', 'Recorder']],
  ['even_spender', ['Even', 'Spender']],
]);

/** @param {YearRecap} recap @param {PayloadStory} story @param {StoryOptions} options @returns {Story['label']} */
const describeLabel = ({ months }, { label, txCount, longestRun }, { formatAmount, formatCount, amounts = true }) => {
  const name = label && LABEL_NAMES.get(label.key);
  if (!label || !name) return null;
  const { monthsAhead, low, high, leavesOut } = label;
  const count = months.length;
  const range = amounts ? `cost between ${formatAmount(low)} and ${formatAmount(high)}` : 'cost about the same';
  const ahead = {
    fact: `${monthsAhead} of ${count} months ended with money left.`,
    short: `${monthsAhead} of ${count} months with money left`,
  };
  const even = leavesOut
    ? { fact: `Leave out ${monthName(leavesOut)}, and every month ${range}.`, short: `Even spending in the other ${count - 1} months` }
    : { fact: `Every month ${range}.`, short: `Even spending in all ${count} months` };
  const recorded = {
    fact: `You recorded ${formatCount(txCount)} ${plural(txCount, 'transaction')}.`,
    short: `${formatCount(txCount)} ${plural(txCount, 'transaction')} recorded`,
  };
  const run = {
    fact: `Your longest run was ${formatCount(longestRun)} ${plural(longestRun, 'day')} in a row.`,
    short: `${formatCount(longestRun)} ${plural(longestRun, 'day')} recorded in a row`,
  };
  const facts = new Map([
    ['steady_saver', [ahead, even]],
    ['regular_saver', [ahead, run]],
    ['careful_recorder', [recorded, run]],
    ['even_spender', [even, recorded]],
  ]).get(label.key) ?? [];
  return { name, facts: facts.map(f => f.fact), short: facts.map(f => f.short) };
};

/** @returns {never} */
const noAmounts = () => {
  throw new Error('This story has no amounts');
};

/** @param {number[]} values */
const middle = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const half = sorted.length / 2;
  return (sorted[Math.floor(half)] + sorted[Math.ceil(half) - 1]) / 2;
};

/** @param {YearRecap|null} recap @param {StoryOptions} options @returns {Story|null} */
export const buildStory = (recap, options) => {
  if (!recap?.available || !recap.story || !recap.months.length) return null;
  const { formatAmount, formatCount, amounts = true } = options;
  const source = recap.story;
  const months = recap.months.map(({ yearMonth, income, expense }) => ({
    yearMonth, income, expense, name: monthName(yearMonth),
  }));
  const spending = months.map(m => m.expense);
  const standout = findStandout(recap, source);
  /** @type {Story} */
  const story = {
    amounts,
    money: amounts ? formatAmount : noAmounts,
    count: formatCount,
    year: recap.year,
    inProgress: recap.inProgress,
    covers: months.length < 12 ? describeCoverage(months.map(m => m.yearMonth)) : null,
    months,
    income: source.income,
    expense: source.expense,
    kept: source.kept,
    transactions: source.txCount,
    ...splitSpending(recap, source),
    standout,
    options: standout ? guessOptions(spending, standout.index) : [],
    usual: standout?.usual ?? middle(spending),
    highest: Math.max(...spending),
    invested: nameInvested(source.invested),
    netWorth: source.netWorth,
    projects: source.projects.filter(p => p.spent > 0).map(p => ({ ...p, name: setApart(p.name) })),
    goals: source.goals.map(goal => ({
      ...goal,
      name: setApart(goal.name),
      part: goal.reached ? 1 : goal.target > 0 ? clamp(goal.saved / goal.target) : 0,
    })),
    prior: comparePrior(recap, source),
    label: describeLabel(recap, source, options),
    chapters: [],
  };
  return { ...story, chapters: CHAPTERS.filter(chapter => chapter.when(story)).map(chapter => chapter.id) };
};
