// @ts-check
import { capitalizeFirst } from './format';
import { describeChange } from './materiality';

/**
 * The parts of `GET /api/transaction/recap/year` the story reads.
 * @typedef {{ key: string, value: number, text?: string|null, baseline?: number|null,
 *   count?: number|null, floor?: number }} RecapTile
 * @typedef {{ yearMonth: string, income: number, expense: number }} RecapMonth
 * @typedef {{ category: string, total: number, share: number|null }} RecapCategory
 * @typedef {{ available: boolean, year: number, inProgress: boolean, coverage: string[],
 *   materialityFloor?: number, tiles: RecapTile[], months: RecapMonth[],
 *   topCategories: RecapCategory[] }} YearRecap
 */

/**
 * `width` is a share of the longest bar. A row without one is drawn with no bar at all.
 * @typedef {{ label: string, value?: string, detail?: string, width?: number }} SlideRow
 * @typedef {'neutral'|'positive'|'negative'} SlideTone
 * @typedef {{ id: string, title: string, text: string[], rows?: SlideRow[], compact?: boolean,
 *   hero?: { value: string, label?: string, tone: SlideTone }, notes?: string[] }} Slide
 * @typedef {{ formatAmount: (value: number) => string, formatCount: (value: number) => string,
 *   hideAmounts?: boolean }} SlideOptions
 */

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/** @param {string} yearMonth @returns {number} */
const monthIndex = (yearMonth) => Number(yearMonth.slice(5, 7)) - 1;

// "January to March, May": a gap in the year stays visible instead of being spanned.
/** @param {string[]} coverage @returns {string} */
export const describeCoverage = (coverage) => {
  /** @type {number[][]} */
  const runs = [];
  for (const month of coverage.map(monthIndex).sort((a, b) => a - b)) {
    const run = runs[runs.length - 1];
    if (run && run[run.length - 1] === month - 1) run.push(month);
    else runs.push([month]);
  }
  return runs
    .map(run => run.length === 1 ? MONTHS[run[0]] : `${MONTHS[run[0]]} to ${MONTHS[run[run.length - 1]]}`)
    .join(', ');
};

/** @param {number[]} values @returns {(value: number) => number} */
const barScale = (values) => {
  const longest = Math.max(...values);
  return (value) => longest > 0 ? value / longest : 0;
};

/** @param {YearRecap} recap @returns {Slide} */
const titleSlide = ({ year, inProgress, coverage }) => {
  const covered = `${coverage.length} of 12 months`;
  const span = describeCoverage(coverage);
  return {
    id: 'title',
    // The no-break space keeps "so far" on one line when the cover wraps.
    title: inProgress ? `Your ${year} so\u00a0far` : `Your ${year}`,
    text: [`Covers ${covered}: ${span}.`],
    rows: [{ label: covered, width: coverage.length / 12 }],
    notes: [span],
  };
};

/** @param {number} income @param {number} expense @param {number|undefined} rate @returns {string} */
const moneyTitleWithoutAmounts = (income, expense, rate) => {
  if (expense > income) return 'You spent more than you earned.';
  return rate ? `You kept ${rate}% of what you earned.` : 'You spent about what you earned.';
};

/** @param {number} income @param {number} expense @param {number|undefined} rate
 *  @param {SlideOptions} options @returns {Slide|null} */
const moneySlide = (income, expense, rate, { formatAmount, hideAmounts }) => {
  if (!(income > 0)) {
    if (hideAmounts || !(expense > 0)) return null;
    return {
      id: 'money',
      title: `You spent ${formatAmount(expense)}.`,
      text: ['No income was logged.'],
      notes: ['No income was logged.'],
    };
  }
  const scale = barScale([income, expense]);
  const rows = [
    { label: 'Earned', width: scale(income) },
    { label: 'Spent', width: scale(expense) },
  ];
  if (hideAmounts) {
    return { id: 'money', title: moneyTitleWithoutAmounts(income, expense, rate), text: [], rows };
  }
  const net = income - expense;
  const kept = net > 0 && rate ? [`You kept ${rate}% of what you earned.`] : [];
  return {
    id: 'money',
    title: `You earned ${formatAmount(income)} and spent ${formatAmount(expense)}.`,
    text: net < 0
      ? [`You spent ${formatAmount(-net)} more than you earned.`]
      : [`That left ${formatAmount(net)}.`, ...kept],
    rows,
    hero: net < 0
      ? { value: formatAmount(-net), label: 'You were short by', tone: 'negative' }
      : { value: formatAmount(net), label: 'That left', tone: 'neutral' },
    notes: kept,
  };
};

/** @param {YearRecap} recap @returns {string} */
const comparedWith = ({ year, coverage }) =>
  coverage.length === 12 ? `${year - 1}` : `the same months of ${year - 1}`;

/** @param {number} year @param {number} from @param {number} to
 *  @param {SlideOptions['formatAmount']} formatAmount @returns {SlideRow[]} */
const twoYearRows = (year, from, to, formatAmount) => {
  const scale = barScale([from, to]);
  return [
    { label: `${year - 1}`, value: formatAmount(from), width: scale(from) },
    { label: `${year}`, value: formatAmount(to), width: scale(to) },
  ];
};

/** @param {YearRecap} recap @param {RecapTile|undefined} tile @param {SlideOptions} options
 *  @returns {Slide|null} */
const lastYearSlide = (recap, tile, { formatAmount }) => {
  if (tile?.baseline == null) return null;
  const { year } = recap;
  const change = describeChange({ current: tile.value, baseline: tile.baseline, floor: tile.floor });
  const amounts = `${year - 1}: ${formatAmount(tile.baseline)}. ${year}: ${formatAmount(tile.value)}.`;
  const rows = twoYearRows(year, tile.baseline, tile.value, formatAmount);
  if (!change.material) {
    return {
      id: 'lastYear',
      title: `Your spending landed close to ${comparedWith(recap)}`,
      text: [amounts],
      rows,
    };
  }
  const more = change.change > 0;
  const difference = `${formatAmount(Math.abs(change.change))} ${more ? 'more' : 'less'}`;
  const percent = change.percent == null ? null : `${Math.abs(change.percent)}% ${more ? 'higher' : 'lower'}`;
  return {
    id: 'lastYear',
    title: `Your spending against ${comparedWith(recap)}`,
    text: [amounts, `You spent ${difference}${percent ? `, ${percent}` : ''}.`],
    rows,
    hero: { value: difference, tone: more ? 'negative' : 'positive' },
    notes: percent ? [percent] : [],
  };
};

/** @param {YearRecap} recap @param {SlideOptions} options @returns {Slide|null} */
const categoriesSlide = ({ topCategories }, { formatAmount, hideAmounts }) => {
  const top = topCategories.filter(c => c.total > 0);
  if (!top.length) return null;
  const scale = barScale(top.map(c => c.total));
  return {
    id: 'categories',
    title: `${capitalizeFirst(top[0].category)} took the biggest share`,
    text: top.map(({ category, total, share }) => {
      const parts = [
        ...(hideAmounts ? [] : [formatAmount(total)]),
        ...(share == null ? [] : [`${share}% of what you spent`]),
      ];
      return `${capitalizeFirst(category)}${parts.length ? `: ${parts.join(', ')}` : ''}.`;
    }),
    rows: top.map(({ category, total, share }) => ({
      label: capitalizeFirst(category),
      value: hideAmounts ? undefined : formatAmount(total),
      detail: share == null ? undefined : `${share}%`,
      width: scale(total),
    })),
  };
};

/** @param {YearRecap} recap @param {SlideOptions} options @returns {Slide|null} */
const monthsSlide = ({ months }, { formatAmount, hideAmounts }) => {
  const spending = months.filter(m => m.expense > 0).sort((a, b) => b.expense - a.expense);
  const heaviest = spending[0];
  const lightest = spending[spending.length - 1];
  if (!heaviest || heaviest.expense === lightest.expense) return null;

  const scale = barScale([heaviest.expense]);
  const covered = new Map(months.map(m => [monthIndex(m.yearMonth), m]));
  const missing = MONTHS.filter((_, i) => !covered.has(i));
  /** @param {RecapMonth} month */
  const named = (month) => MONTHS[monthIndex(month.yearMonth)];
  /** @param {RecapMonth} month */
  const at = (month) => hideAmounts ? '' : `, at ${formatAmount(month.expense)}`;
  return {
    id: 'months',
    title: `${named(heaviest)} was your heaviest month, ${named(lightest)} your lightest`,
    text: [
      `Most spent: ${named(heaviest)}${at(heaviest)}.`,
      `Least spent: ${named(lightest)}${at(lightest)}.`,
      ...(missing.length ? [`Not included: ${missing.join(', ')}.`] : []),
    ],
    compact: true,
    rows: MONTHS.map((name, i) => {
      const month = covered.get(i);
      return {
        label: name.slice(0, 3),
        value: !hideAmounts && (month === heaviest || month === lightest) && month
          ? formatAmount(month.expense) : undefined,
        width: month ? scale(month.expense) : undefined,
      };
    }),
    notes: missing.length ? ['Months without a bar are not included.'] : [],
  };
};

/** @param {YearRecap} recap @param {RecapTile|undefined} tile @param {SlideOptions} options
 *  @returns {Slide|null} */
const climbSlide = (recap, tile, { formatAmount }) => {
  if (tile?.baseline == null) return null;
  const { year } = recap;
  const change = describeChange({ current: tile.value, baseline: tile.baseline, floor: recap.materialityFloor });
  if (change.direction !== 'up') return null;
  const more = `${formatAmount(change.change)} more`;
  const single = tile.count === 1;
  const percent = single || change.percent == null ? '' : `, ${change.percent}% higher`;
  const basis = `than in ${comparedWith(recap)}`;
  return {
    id: 'climb',
    title: `${tile.text} climbed the most`,
    text: [
      `From ${formatAmount(tile.baseline)} to ${formatAmount(tile.value)}.`,
      `That is ${more} ${basis}${percent}${single ? ', on a single purchase' : ''}.`,
    ],
    rows: twoYearRows(year, tile.baseline, tile.value, formatAmount),
    hero: { value: more, tone: 'negative' },
    notes: [`${basis}${percent}`, ...(single ? ['on a single purchase'] : [])],
  };
};

/** @param {RecapTile|undefined} tile @param {SlideOptions} options @returns {Slide|null} */
const netWorthSlide = (tile, { formatAmount }) => {
  if (tile?.baseline == null) return null;
  const { value, baseline } = tile;
  const change = describeChange({ current: value, baseline, floor: tile.floor });
  const difference = `${formatAmount(Math.abs(change.change))} ${change.change > 0 ? 'more' : 'less'}`;
  // A bar has no honest length for a net worth below zero.
  const scale = value >= 0 && baseline >= 0 ? barScale([value, baseline]) : () => undefined;
  const verdict = { up: 'grew', down: 'slipped', flat: 'held steady' }[change.direction];
  return {
    id: 'netWorth',
    title: `Your net worth ${verdict}`,
    text: [
      `Start: ${formatAmount(baseline)}. End: ${formatAmount(value)}.`,
      ...(change.material ? [`That is ${difference}.`] : []),
    ],
    rows: [
      { label: 'Start', value: formatAmount(baseline), width: scale(baseline) },
      { label: 'End', value: formatAmount(value), width: scale(value) },
    ],
    ...(change.material && {
      hero: { value: difference, tone: /** @type {SlideTone} */ (change.change > 0 ? 'positive' : 'negative') },
    }),
  };
};

/** @param {YearRecap} recap @param {number} count @param {SlideOptions} options @returns {Slide|null} */
const transactionsSlide = ({ coverage }, count, { formatCount }) => {
  if (!(count > 0)) return null;
  const rest = `transaction${count === 1 ? '' : 's'} across ${coverage.length} months`;
  return {
    id: 'transactions',
    title: 'You logged',
    text: [`${formatCount(count)} ${rest}.`],
    hero: { value: formatCount(count), tone: 'neutral' },
    notes: [rest],
  };
};

/** @param {Slide} title @param {Slide|null} money @param {Slide|null} categories
 *  @returns {Slide|null} */
const summarySlide = (title, money, categories) => {
  if (!money && !categories) return null;
  return {
    id: 'summary',
    title: title.title,
    text: [...title.text, ...(money ? [money.title, ...money.text] : []), ...(categories ? [`${categories.title}.`] : [])],
    rows: categories?.rows?.slice(0, 3),
    notes: money ? [money.title, ...money.text] : [],
  };
};

/** @param {YearRecap} recap @param {SlideOptions} options @returns {Slide[]} */
export const buildYearRecapSlides = (recap, options) => {
  if (!recap?.available) return [];
  const tiles = new Map(recap.tiles.map(t => [t.key, t]));
  /** @param {string} key */
  const amount = (key) => tiles.get(key)?.value ?? 0;

  const title = titleSlide(recap);
  const money = moneySlide(amount('income'), amount('expense'), tiles.get('savingsRate')?.value, options);
  const categories = categoriesSlide(recap, options);
  const shown = !options.hideAmounts;
  const slides = [
    title,
    money,
    shown ? lastYearSlide(recap, tiles.get('expense'), options) : null,
    categories,
    monthsSlide(recap, options),
    shown ? climbSlide(recap, tiles.get('topMover'), options) : null,
    shown ? netWorthSlide(tiles.get('netWorth'), options) : null,
    transactionsSlide(recap, amount('txCount'), options),
    summarySlide(title, money, categories),
  ];
  return slides.filter(slide => slide !== null);
};
