// @ts-check
import { blend, CATEGORY_COLOURS, COLOURS, incomeShades } from '../colour';
import { radiusFor, ringFields, swing } from '../geometry';
import { corner } from '../layout';
import { countTo, mix, smooth, spring } from '../motion';
import { percentOf } from '../wording';
import { CAME_IN } from './opening';
import { FAR, hero, onRing } from './shared';

/** @typedef {import('../types').Story} Story @typedef {import('../types').Stage} Stage
 *  @typedef {import('../types').TextMark} TextMark @typedef {import('../geometry').Ring} Ring */

const SMALLEST_LABEL = 11.5;
const AT_REST = 99;

/** How far the screen has gone from all the income to the part that stayed. @param {number} t */
const keptAt = (t) => spring(t - 0.6, 0.55, 0.82);

// No word goes higher than this: the progress marks and the buttons are there.
/** @param {import('../types').Layout} layout */
const ceiling = ({ safe, bare }) => safe.top + (bare ? 24 : 62);

/** @param {Story} story */
export const keptShare = ({ income, expense, kept }) => Math.max(0, kept) / Math.max(income, expense, 1e-9);

/** @param {Story} story @param {number} amount */
const sizeOf = (story, amount) => story.amounts ? story.money(amount) : percentOf(amount, story.expense) ?? '';

// What the big number says about the money that stayed, or about the money that did not.
/** @param {Story} story @returns {{ number: string, caption: string }|null} */
const outcome = (story) => {
  const { income, expense, kept, amounts, money } = story;
  if (kept > 0) {
    return amounts
      ? { number: money(kept), caption: 'stayed with you' }
      : { number: percentOf(kept, income) ?? '', caption: 'of what came in stayed with you' };
  }
  if (amounts) {
    if (!(income > 0)) return { number: money(expense), caption: 'went out' };
    return { number: money(expense), caption: kept < 0 ? `went out, ${money(-kept)} more than came in` : 'went out, the same as came in' };
  }
  if (!(income > 0)) return null;
  if (kept === 0) return { number: '100%', caption: 'of what came in went out' };
  return { number: percentOf(-kept, income) ?? '', caption: 'more went out than came in' };
};

/** @param {Story} story */
const firstName = ({ categories: [first], expense }) => {
  const share = first.amount / expense;
  return share > 0.29 && share < 0.37 ? `${first.name}, about a third` : first.name;
};

/** @param {Story['categories'][number]} category @param {Story} story */
const times = ({ count }, story) => count ? `, ${story.count(count)} times` : '';

/** @param {Ring} ring @param {number} radius @param {number} x */
const topOf = (ring, radius, x) => ring.y - Math.sqrt(Math.max(0, radius * radius - (x - ring.x) ** 2));

/** @param {Ring} ring @param {number} radius @param {number} y */
const rightOf = (ring, radius, y) => ring.x + Math.sqrt(Math.max(0, radius * radius - (y - ring.y) ** 2));

/** @typedef {{ ring: Ring, inner: number, since: number, index: number, width: number }} Place */

// On a tall screen the first category gets a big amount inside its ring, the others ride on theirs.
/** @param {Stage} stage @param {Place} place @returns {TextMark[]|null} */
const tallLabel = ({ story, layout, type }, { ring, inner, since, index, width: grown }) => {
  const { unit, body, margin, width, foot } = layout;
  const category = story.categories[index];
  const amount = sizeOf(story, category.amount);
  const thick = ring.radius - inner;
  const alpha = smooth((since - 0.15) / 0.4);
  if (index === 0 && grown > 84 * unit) {
    if (thick < 84 * unit) return [];
    const middle = (topOf(ring, ring.radius, margin) + (inner ? topOf(ring, inner, margin) : foot - body)) / 2;
    const room = rightOf(ring, ring.radius, middle - body) - margin - 14 * unit;
    const size = type.fit(amount, Math.min(thick * 0.42, 52 * unit), 400, Math.max(70 * unit, room));
    const y = middle - size * 0.32;
    if (y < ceiling(layout)) return null;
    const name = type.cut(firstName(story), body, 500, Math.max(room, width * 0.4), 'text');
    return [
      { text: name, x: margin, y, size: body, weight: 500, face: 'text', alpha },
      { text: amount, x: margin - size * 0.03, y: y + Math.max(size * 0.94, body * 1.45), size, weight: 400, face: 'display', alpha },
    ];
  }
  const size = Math.min(body * 0.94, thick * 0.6);
  const radius = (inner + ring.radius) / 2 - size * 0.34;
  if (size < SMALLEST_LABEL || topOf(ring, radius, margin) < ceiling(layout)) return null;
  const detail = `  ${amount}${times(category, story)}`;
  const name = type.cut(category.name, size, 500, width * 0.8 - type.width(detail, size, 500, 'text'), 'text');
  return [onRing(layout, ring, radius, `${name}${detail}`, size, since)];
};

// On a wide screen the labels step down through the rings, each beginning inside its own.
/** @param {Stage} stage @param {Place} place @returns {TextMark[]|null} */
const wideLabel = ({ story, layout, type }, { ring, inner, since, index }) => {
  const { unit, body, head, margin, width, height, short } = layout;
  const first = index === 0;
  const category = story.categories[index];
  const size = first ? Math.min((ring.radius - inner) * 0.3, head * 1.5) : body * 1.05;
  const y = first ? height * (short ? 0.46 : 0.47) : height * (0.2 + (index - 1) * (short ? 0.12 : 0.11));
  const lower = y + size * 1.1;
  const left = Math.max(margin, inner ? rightOf(ring, inner, lower) + 16 * unit : margin);
  const room = Math.min(width - margin - left, width * 0.24);
  const amount = sizeOf(story, category.amount);
  if (size < SMALLEST_LABEL || type.width(amount, size, first ? 400 : 500, first ? 'display' : 'text') > room) return null;
  const x = left - (1 - spring(since, 0.6, 0.8)) * 14 * unit;
  const alpha = smooth((since - 0.15) / 0.4);
  const nameSize = body * (first ? 1 : 0.94);
  const name = type.cut(first ? firstName(story) : `${category.name}${times(category, story)}`, nameSize, 500, room, 'text');
  return [
    { text: name, x, y, size: nameSize, weight: 500, face: 'text', alpha },
    { text: amount, x: x - (first ? size * 0.03 : 0), y: lower, size, weight: first ? 400 : 500, face: first ? 'display' : 'text', alpha },
  ];
};

/** @param {Stage} stage @param {Ring} outer @returns {TextMark[]} */
const restLabel = ({ story, layout, type, t }, outer) => {
  const { wide, margin, width, top, foot, head, body } = layout;
  if (story.rest / Math.max(story.income, story.expense) < 0.02) return [];
  const amount = sizeOf(story, story.rest);
  const radius = outer.radius + body * 0.8;
  const high = !wide && topOf(outer, radius, margin) < ceiling(layout);
  if (!wide && !high) return [onRing(layout, outer, radius, `Everything else  ${amount}`, body * 0.94, t - 6.6)];
  const y = high ? top + head * 0.4 : foot;
  const room = high ? width - margin - rightOf(outer, outer.radius, y + body * 2) - 12 : FAR;
  if (room < type.width('everything else', body, 450, 'text')) return [];
  return [
    ...type.words(amount, width - margin, y, type.fit(amount, head * 1.1, 400, room), FAR, t - 6.6, { right: true }),
    ...type.body('everything else', width - margin, y + body * 1.6, body, FAR, t - 6.8, { right: true }),
  ];
};

/** @param {Ring[]} rings @param {number} i */
const widthOf = (rings, i) => rings[i].radius - (i ? rings[i - 1].radius : 0);

/** @param {Stage} stage @param {Ring[]} rings @param {Ring[]} settled The rings once they stop growing. */
const placeNames = (stage, rings, settled) => {
  const { story: { categories }, layout } = stage;
  const place = layout.wide ? wideLabel : tallLabel;
  const before = rings.length - categories.length - 1;
  return categories.map((_, index) => place(stage, {
    ring: rings[before + index],
    inner: before + index ? rings[before + index - 1].radius : 0,
    since: stage.t - 4.2 - index * 0.5,
    index,
    width: widthOf(settled, settled.length - categories.length - 1 + index),
  }));
};

/** @param {Stage} stage @param {Ring[]} rings @param {Ring[]} settled @returns {TextMark[]} */
const ringNames = (stage, rings, settled) => [
  ...placeNames(stage, rings, settled).flatMap(marks => marks ?? []),
  ...restLabel(stage, rings[rings.length - 2]),
];

// For a year whose rings are too thin to carry their names.
/** @param {Stage} stage @returns {TextMark[]} */
const oneSentence = ({ story, layout, type, t }) => {
  const { margin, width, top, head, wide } = layout;
  const [first] = story.categories;
  const room = wide ? width * 0.5 : width - margin * 2;
  const name = type.cut(first.name, head, 400, room);
  const share = `${sizeOf(story, first.amount)}${story.amounts ? '' : ' of what went out'}`;
  return type.words(`${name} took the most, ${share}.`, margin, top + head * 0.3, head, room, t - 4.4);
};

// The year in one cut, before the cut opens into categories.
/** @param {Stage} stage @returns {TextMark[]} */
const wentOut = ({ story, layout, type, t }) => {
  const alpha = smooth((t - 1.6) / 0.4) * (1 - smooth((t - 3.7) / 0.35));
  if (alpha <= 0 || story.kept <= 0) return [];
  const { wide, width, margin, top, body } = layout;
  const x = wide ? width * 0.56 : margin;
  const room = width - margin - x;
  const text = story.amounts ? story.money(story.expense) : percentOf(story.expense, story.income) ?? '';
  const size = type.fit(text, layout.number * (wide ? 0.8 : 0.86), 350, room);
  const y = top + size * (wide ? 0.6 : 0.72);
  return [
    ...type.words(text, x, y, size, FAR, t - 1.6, { weight: 350 }),
    ...type.body(story.amounts ? 'went out' : 'of what came in went out', x, y + body * 1.8, body, room, t - 1.9),
  ].map(mark => ({ ...mark, alpha: mark.alpha * alpha }));
};

/** @param {Stage} stage @returns {TextMark[]} */
const heroMarks = (stage) => {
  const { story, layout, t } = stage;
  const k = keptAt(t);
  const result = outcome(story);
  if (!result) return [];
  if (story.kept <= 0) return hero(stage, result.number, result.caption, { t: t - 1.6 });

  const { width, height, foot, margin, unit } = layout;
  const seat = corner(layout);
  const [x, y] = [width / 2 + Math.cos(seat.angle) * seat.distance, height / 2 + Math.sin(seat.angle) * seat.distance];
  const radius = radiusFor(width, height, x, y, keptShare(story));
  const inside = rightOf({ x, y, radius }, radius, foot - layout.number * 0.6) - margin - 16 * unit;
  const room = Math.max(inside, width * 0.3);
  if (!story.amounts) return hero(stage, result.number, result.caption, { t: t - 1.6, room });
  return hero(stage, story.money(countTo(story.income, story.kept, k)), t < 1 ? CAME_IN : result.caption, {
    t: 9,
    widest: story.money(story.income),
    room: mix(width, room, Math.min(1, k)),
    captionAlpha: smooth(Math.abs(t - 1) / 0.2),
  });
};

// The screen cut into what stayed and what went, then what went cut into categories.
/** @param {Stage} stage */
const cut = ({ story, layout, t, moment }) => {
  const { categories, expense, months } = story;
  const k = keptAt(t);
  const kept = mix(1, keptShare(story), k);
  const gone = 1 - kept;
  const cuts = categories.map((c, i) => (c.amount / expense) * spring(t - 4 - i * 0.5, 0.6, 0.78) * gone);
  const shades = incomeShades(months.length);
  const settled = smooth(t / 0.8);
  const income = kept > 1e-4 ? months.map((month, i) => {
    const share = story.income > 0 ? month.income / story.income : 1 / months.length;
    return { share: kept * share, colour: blend(shades[i], COLOURS.teal, settled), amount: Math.max(0, story.kept) * share };
  }) : [];
  const seat = corner(layout);
  return ringFields(layout, [
    ...income,
    ...categories.map((c, i) => ({ share: Math.max(0, cuts[i]), colour: CATEGORY_COLOURS[i], warm: true, amount: c.amount })),
    {
      share: Math.max(0, gone - cuts.reduce((a, b) => a + b, 0)),
      colour: blend(COLOURS.rose, COLOURS.blush, (t - 3.8) / 2.4),
      warm: true,
      amount: story.rest,
    },
  ], () => swing(layout, seat, seat, 0, moment.drift), t);
};

/** @type {import('../types').Chapter} */
export const spending = {
  id: 'spending',
  title: 'Where your money went',
  bars: ['db', 'dbp', 'dbpk', 'dbpk', 'dbpks', 'dbp'],
  cut: 1100,
  effects: [{ sound: 'stamp', at: 1 }, { sound: 'tick', at: 4, length: 2.6 }],
  continues: ['opening'],
  when: story => story.expense > 0 && story.categories.length > 0,

  say: (story) => {
    const { categories, rest, expense, amounts, money } = story;
    const result = outcome(story);
    const list = categories.map(c => `${c.name} ${sizeOf(story, c.amount)}${times(c, story)}`);
    return [
      ...(amounts && story.kept > 0 ? [`${money(expense)} went out.`] : []),
      ...(result ? [`${result.number} ${result.caption}.`] : []),
      `Where it went: ${[...list, ...(rest > 0 ? [`everything else ${sizeOf(story, rest)}`] : [])].join('; ')}.`,
    ];
  },

  draw: (stage) => {
    const { t } = stage;
    const { rings, shapes } = cut(stage);
    const atRest = { ...stage, t: AT_REST };
    const settled = cut(atRest).rings;
    const fits = placeNames(atRest, settled, settled).every(marks => marks);
    const names = fits ? ringNames(stage, rings, settled) : oneSentence(stage);
    return { shapes, marks: [...wentOut(stage), ...heroMarks(stage), ...(t > 4 ? names : [])] };
  },
};
