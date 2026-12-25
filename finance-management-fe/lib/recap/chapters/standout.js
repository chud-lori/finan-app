// @ts-check
import { blend, CATEGORY_COLOURS, COLOURS } from '../colour';
import { block, levelAt, ringFields, swing, under } from '../geometry';
import { corner, monthScale } from '../layout';
import { clamp, countTo, mix, smooth, spring } from '../motion';
import { describeTimes, percentOf } from '../wording';
import { sentence } from './shared';
import { keptShare } from './spending';

/** @typedef {import('../types').Story} Story @typedef {import('../types').Stage} Stage
 *  @typedef {import('../types').Standout} Standout @typedef {import('../types').Layout} Layout
 *  @typedef {import('../types').Shape} Shape @typedef {import('../types').Mark} Mark
 *  @typedef {import('../types').Moment} Moment */

/** Seconds of the chapter before it waits for an answer. */
export const QUESTION_AT = 4;

/** @param {Story} story */
const standoutOf = story => /** @type {Standout} */ (story.standout);

/** @param {Standout} standout */
const question = ({ times }) => {
  const phrase = describeTimes(times);
  return `One month cost ${phrase ? `${phrase} a usual one` : 'more than the rest'}.`;
};

/** @param {Standout} standout */
const comparison = ({ times }) => {
  const phrase = describeTimes(times);
  return phrase ? `${sentence(phrase)} a usual month.` : 'The most of any month.';
};

/** @param {Story} story @param {number} value */
const amountIn = (story, value) => story.amounts ? `, ${story.money(value)}` : '';

/** @param {Story} story @param {Moment['pick']} pick */
const guessed = (story, pick) => {
  if (pick == null || pick === standoutOf(story).index) return '';
  const month = story.months[pick];
  return `You picked ${month.name}${amountIn(story, month.expense)}.`;
};

/** @param {Story} story */
const causeLine = (story) => {
  const { cause, amount } = standoutOf(story);
  if (!cause) return null;
  const share = story.amounts ? story.money(cause.amount) : percentOf(cause.amount, amount);
  return `${share} of it was ${cause.name}`;
};

/** @param {Story} story @param {Moment['pick']} [pick] */
export const sayAnswer = (story, pick) => {
  const { name, amount, index } = standoutOf(story);
  const cause = causeLine(story);
  return [
    `It was ${name}${amountIn(story, amount)}.`,
    comparison(standoutOf(story)),
    ...(cause ? [`${sentence(cause)}.`] : []),
    ...(pick === index ? ['You knew.'] : [guessed(story, pick)].filter(Boolean)),
  ];
};

/** @param {Layout} layout */
export const waterline = ({ height, short }) => height * (short ? 0.42 : 0.5);

/** @param {Layout} layout @param {Story} story @param {number} option */
export const optionX = ({ width }, story, option) => ((option + 0.5) / story.months.length) * width;

// The edge between what stayed and what went swings flat and becomes the year's line.
/** @param {Stage} stage @param {import('../types').Rgb} tone @returns {Shape[]} */
const flattening = ({ story, layout, t, moment }, tone) => {
  const { height, width } = layout;
  const share = mix(keptShare(story), 1 - waterline(layout) / height, spring(t - 0.1, 0.55, 0.85));
  const settled = smooth(t / 0.5);
  const start = corner(layout);
  const from = { ...start, angle: (start.angle + 2 * Math.PI) % (2 * Math.PI) };
  const to = { angle: Math.PI * 1.5, distance: 200 * width };
  const spent = [
    ...story.categories.map((c, i) => ({ amount: c.amount, colour: CATEGORY_COLOURS[i] })),
    { amount: story.rest, colour: COLOURS.blush },
  ];
  return ringFields(layout, [
    { share, colour: COLOURS.teal },
    ...spent.map(({ amount, colour }) => ({
      share: (amount / story.expense) * (1 - share),
      colour: blend(colour, tone, settled),
      warm: true,
    })),
  ], u => swing(layout, from, to, spring(u, 0.5, 0.9), moment.drift), t).shapes;
};

/** @param {Stage} stage */
const edge = ({ story, layout, t, moment }) => {
  const { width, height, unit } = layout;
  const { index, usual } = standoutOf(story);
  const count = story.months.length;
  const flat = waterline(layout);
  const scale = monthScale(layout, story.highest);
  const since = t - QUESTION_AT;
  const climb = spring(since - 1.05, 0.62, 0.78);
  const { near = 0, press = 0 } = moment;

  const values = story.months.map((month, i) => {
    const target = i === index ? mix(Math.min(usual, month.expense), month.expense, climb) : month.expense;
    return mix(flat, target * scale, spring(since - Math.abs(i - index) * 0.045, 0.7, 0.8));
  });
  const bump = (/** @type {number} */ u, pressed = press) => {
    if (since > 0) return 0;
    const reach = count / 12;
    const swell = story.options.reduce((sum, option, i) =>
      sum + Math.exp(-(((u - option - 0.5) / (0.62 * reach)) ** 2)) * (1 + pressed * (near === i ? 0.9 : -0.35)), 0);
    return swell * smooth((t - 1.8) / 0.6) * 34 * Math.max(unit, 0.7);
  };
  const sway = (/** @type {number} */ u) => 1.6 * Math.sin(u * 1.05 + moment.drift * 1.1) * (1 - smooth(since));
  /** @type {(u: number, value: number) => import('../types').Point} */
  const at = (u, value) => [(u / count) * width, height - value - (value ? bump(u) + sway(u) : 0)];
  return { values, at, bump, scale, climb, since, flat };
};

// The part of the month that its cause explains, in the stronger colour.
/** @param {Stage} stage @param {ReturnType<typeof edge>} line @param {import('../types').Rgb} tone @returns {Shape[]} */
const causeShape = ({ story, layout }, { values, at, scale, climb, since }, tone) => {
  if (climb <= 0) return [];
  const { index, cause, amount, usual } = standoutOf(story);
  const floor = (cause ? amount - cause.amount : Math.min(usual, amount)) * scale;
  const above = [];
  for (let i = -40; i <= 120; i++) {
    const u = clamp(index + i / 80, 0, values.length);
    const value = levelAt(values, u);
    if (value >= floor) above.push(at(u, value));
  }
  if (above.length < 3) return [];
  const y = layout.height - floor;
  return [{
    path: { points: [...above, [above[above.length - 1][0], y], [above[0][0], y]] },
    colour: blend(tone, COLOURS.rose, (since - 1.1) / 0.5),
    warm: true,
  }];
};

/** @param {Stage} stage @param {ReturnType<typeof edge>} line @returns {Mark[]} */
const optionMarks = ({ story, layout, type, t, moment }, { bump, flat, since }) => {
  if (since > 0.4) return [];
  const { width, height, margin, body, unit } = layout;
  const { near = 0, press = 0 } = moment;
  const size = body * 1.15;
  const measure = (/** @type {string} */ name) => type.width(name, size, 500, 'text');
  const full = story.options.map(option => story.months[option].name);
  // A name near the side of the screen moves inwards, towards its neighbour.
  const startOf = (/** @type {string} */ name, /** @type {number} */ i) => {
    const across = measure(name);
    return clamp(optionX(layout, story, story.options[i]) - across / 2, margin * 0.5, width - margin * 0.5 - across);
  };
  const tight = full.some((name, i) => i > 0 && startOf(name, i) < startOf(full[i - 1], i - 1) + measure(full[i - 1]) + 12);
  return story.options.flatMap((option, i) => {
    const x = optionX(layout, story, option);
    const y = height - flat - bump(option + 0.5);
    const name = tight ? full[i].slice(0, 3) : full[i];
    const alpha = smooth((t - 2 - i * 0.14) / 0.35) * (1 - smooth(since / 0.3));
    const radius = 3.4 * Math.max(1, unit) * (1 + press * (near === i ? 0.8 : 0));
    return [
      {
        // The name keeps its place while the edge rises, or the edge would cut through it.
        text: name, y: height - flat - bump(option + 0.5, 0) + size * 2.5, size, weight: 500, face: /** @type {const} */ ('text'), alpha,
        x: startOf(name, i),
      },
      {
        alpha,
        draw: (/** @type {import('../types').Ctx} */ ctx) => {
          ctx.beginPath();
          ctx.arc(x, y + size * 0.95, radius, 0, Math.PI * 2);
          ctx.fill();
        },
      },
    ];
  });
};

/** @param {Stage} stage @param {ReturnType<typeof edge>} line @returns {Mark[]} */
const monthNames = ({ story, layout }, { since }) => {
  if (since <= 0.6) return [];
  const { width, bottom, wide, margin, body } = layout;
  const count = story.months.length;
  return story.months.map(({ name }, i) => ({
    text: wide || count < 7 ? name.slice(0, 3) : name[0],
    x: ((i + 0.5) / count) * width,
    y: bottom - Math.max(18, margin * 0.6),
    size: Math.max(12.5, Math.min(body * 0.8, (width / count) * 0.6)),
    weight: 500,
    face: 'text',
    align: 'center',
    alpha: smooth((since - 0.6 - i * 0.03) / 0.4),
  }));
};

/** @param {Stage} stage @param {ReturnType<typeof edge>} line @returns {Mark[]} */
const peakMarks = ({ story, layout, type }, { climb, since, scale }) => {
  if (climb <= 0) return [];
  const { width, height, wide, margin, body, unit } = layout;
  const standout = standoutOf(story);
  const { index, amount, usual, times } = standout;
  const count = story.months.length;
  const column = width / count;
  const left = index + 0.5 > count / 2;
  const gap = Math.min(column * 0.62, width * 0.14) + 10 * unit;
  const x = (index + 0.5) * column + (left ? -gap : gap);
  const room = left ? x - margin : width - x - margin;
  const ratio = story.amounts || times == null ? null : times;
  const final = ratio == null ? (story.amounts ? story.money(amount) : null) : `${ratio.toFixed(1)}×`;
  const cause = causeLine(story);
  const size = final ? type.fit(final, layout.number * (wide ? 0.8 : 0.76), 350, room) : 0;
  const y = height - amount * scale + size * 0.76;
  /** @type {Mark[]} */
  const marks = [];
  if (final) {
    const now = story.amounts
      ? story.money(countTo(Math.min(usual, amount), amount, climb))
      : `${mix(1, /** @type {number} */ (ratio), clamp(climb > 0.996 ? 1 : climb)).toFixed(1)}×`;
    marks.push({
      text: now, x, y, size, weight: 350, face: 'display',
      align: left ? 'right' : 'left',
      alpha: smooth((since - 1.1) / 0.4),
    });
  }
  if (cause) marks.push(...type.body(cause, x, y + body * 1.7, body, room, since - 2.6, { right: left }));
  return marks;
};

/** @param {Stage} stage @param {number} since @returns {Mark[]} */
const headline = ({ story, layout, type, t, moment }, since) => {
  const { wide, short, width, margin, top, head, body } = layout;
  const standout = standoutOf(story);
  const room = wide ? width * 0.62 : width - margin * 2;
  const y = top + head * (wide ? 0.1 : 0.3);
  const leaving = 1 - smooth(since / 0.25);
  if (leaving > 0) {
    const first = type.words(question(standout), margin, y, head, room, t - 1);
    const second = type.words('Which was it?', margin, first.end + head * 1.12, head, room, t - 1.5);
    return [...first, ...second].map(mark => ({ ...mark, alpha: mark.alpha * leaving }));
  }
  const right = moment.pick === standout.index;
  const answer = right ? `${standout.name}. You knew.` : `It was ${standout.name}.`;
  const title = type.words(answer, margin, y, head * 1.12, room, since - 2);
  const detail = [comparison(standout), guessed(story, moment.pick)].filter(Boolean).join(' ');
  const detailRoom = short ? width * 0.6 : wide ? width * 0.42 : room;
  return [...title, ...type.body(detail, margin, title.end + head * 1.1, body, detailRoom, since - 2.4)];
};

/** @type {import('../types').Chapter} */
export const standout = {
  id: 'standout',
  title: 'The month that stood out',
  bars: ['d', 'db', 'dbp', 'dbpks', 'dbpks', 'dbp'],
  cut: 1000,
  effects: [
    { sound: 'clock', at: 2 },
    { sound: 'tick', at: QUESTION_AT + 1, length: 1 },
    { sound: 'right', at: QUESTION_AT + 2 },
  ],
  continues: ['spending'],
  cover: 'pink',
  from: ({ width, height }) => [width * 0.5, height],
  when: story => story.standout !== null && story.options.length === 3 && story.expense > 0,
  say: story => [question(standoutOf(story)), 'Which was it?'],

  draw: (stage) => {
    const { layout, t, previous } = stage;
    const { width, height } = layout;
    const tone = blend(COLOURS.rose, COLOURS.pink, (t - 0.2) / 1.2);
    const line = edge(stage);
    const shapes = t < 1.7 && previous === 'spending' ? flattening(stage, tone) : [
      { path: block(0, 0, width, height), colour: COLOURS.teal },
      { path: under(line.values, line.at), colour: tone, warm: true, amount: line.since > 3 ? stage.story.expense : 0 },
      ...causeShape(stage, line, tone),
    ];
    return {
      shapes,
      marks: [
        ...optionMarks(stage, line),
        ...monthNames(stage, line),
        ...peakMarks(stage, line),
        ...headline(stage, line.since),
      ],
    };
  },
};
