// @ts-check
import { COLOURS, GROWTH } from '../colour';
import { block, disc } from '../geometry';
import { mix, smooth, spring } from '../motion';
import { percentOf } from '../wording';
import { FAR } from './shared';

/** @typedef {import('../types').Stage} Stage @typedef {import('../types').Story} Story
 *  @typedef {import('../types').Mark} Mark @typedef {import('../types').Shape} Shape */

// Without amounts a net worth can only be told as growth, which needs a start and an end above zero, and a change.
/** @param {Story} story */
const readingOf = ({ netWorth, amounts }) => {
  if (!netWorth) return null;
  const { start, end } = netWorth;
  if (!amounts && (start == null || start <= 0 || end <= 0 || start === end)) return null;
  return { start, end, change: start == null ? null : end - start };
};

/** @param {Story} story */
const growth = (story) => {
  const reading = readingOf(story);
  if (!reading || reading.start == null || reading.change == null) return null;
  return percentOf(Math.abs(reading.change), reading.start);
};

/** @param {Story} story */
const investedPart = ({ amounts, invested, income, money }) =>
  invested && (amounts ? money(invested.amount) : percentOf(invested.amount, income));

/** @param {Story} story */
const headline = (story) => {
  const reading = readingOf(story);
  const { amounts, money, invested, year, inProgress } = story;
  if (!reading) return `You put money into ${invested?.name} in ${year}${inProgress ? ' so far' : ''}.`;
  const { start, end, change } = reading;
  if (start == null || change == null) return `Your net worth in ${year}.`;
  if (change === 0) return 'Your net worth is where it began the year.';
  const by = growth(story);
  if (!amounts) return `Your net worth ${change > 0 ? 'grew' : 'fell'} by ${by}.`;
  return change > 0 && start > 0 ? `Your net worth grew by ${money(change)}.` : `Your net worth went from ${money(start)} to ${money(end)}.`;
};

// The last reading can be older than today, so it is dated by the last month the story covers.
/** @param {Story} story */
const readBy = ({ months }) => `by ${months[months.length - 1].name}`;

/** @param {Story} story */
const investedCaption = ({ amounts, invested }) => `${amounts ? 'went' : 'of what came in went'} into ${invested?.name}`;

// What stands in the middle of the circle.
/** @param {Story} story @returns {{ number: string, caption: string }|null} */
const centre = (story) => {
  const { amounts, money, invested } = story;
  const reading = readingOf(story);
  if (!reading) {
    const part = investedPart(story);
    return part && invested ? { number: part, caption: amounts ? `into ${invested.name}` : 'of what came in' } : null;
  }
  if (amounts) return { number: money(reading.end), caption: `net worth ${readBy(story)}` };
  const by = growth(story);
  return by === null ? null : { number: by, caption: `${(reading.change ?? 0) > 0 ? 'more' : 'less'} than at the start` };
};

// A circle cannot show a debt, so a net worth at or below zero is told in words alone.
/** @param {Stage} stage @param {{ start: number|null, end: number }} reading @returns {Mark[]} */
const inWords = ({ story, layout, type, t }, { start, end }) => {
  const { wide, width, height, margin, body } = layout;
  const x = wide ? width * 0.42 : margin;
  const room = width - margin - x;
  const now = story.money(end);
  const size = type.fit(now, layout.number * (wide ? 1.2 : 0.95), 350, room);
  const y = height * (wide ? 0.6 : 0.52);
  return [
    ...type.words(now, x - size * 0.03, y, size, FAR, t - 2, { weight: 350 }),
    ...type.body(`net worth ${readBy(story)}`, x, y + body * 1.7, body, room, t - 2.3),
    ...(start == null ? [] : type.body(`${story.money(start)} at the start`, x, y + body * 3.2, body, room, t - 2.8)),
  ];
};

/** @param {Stage} stage @param {{ x: number, y: number, radius: number, scale: number, drawn: boolean }} circle
 *  @returns {{ shapes: Shape[], marks: Mark[], edge?: { top: number, right: number } }} */
const investedCircle = ({ story, layout, type, t }, circle) => {
  const { invested } = story;
  const part = investedPart(story);
  if (!invested || !part) return { shapes: [], marks: [] };
  const { wide, width, margin, bottom, head, body } = layout;
  const y = bottom - margin - body * 1.1;
  const radius = circle.scale * Math.sqrt(invested.amount);
  const size = type.fit(part, head * 0.92, 400, width * (wide ? 0.3 : 0.62));
  const fits = circle.drawn && radius < circle.radius * 0.4;
  const x = margin + radius * (wide ? 1 : 0.8);
  const chord = circle.radius ** 2 - (y - size * 0.7 - circle.y) ** 2;
  const beside = circle.drawn && !wide && chord > 0 ? circle.x - Math.sqrt(chord) - margin - 8 : FAR;
  const k = spring(t - 3.6, 0.55, 0.7);
  return {
    ...(fits && { edge: { top: y - size * 1.05 - radius * 2, right: x + radius } }),
    shapes: fits ? [{
      path: disc(mix(-radius * 1.5, x, k), y - size * 1.05 - radius, radius),
      colour: COLOURS.paper,
      amount: invested.amount,
    }] : [],
    marks: [
      ...type.words(part, margin, y, type.fit(part, size, 400, Math.max(90, beside)), FAR, t - 4),
      ...type.body(type.cut(investedCaption(story), body, 450, wide ? width * 0.32 : width - margin * 2, 'text'), margin, y + body * 1.6, body, FAR, t - 4.2),
    ],
  };
};

/** @type {import('../types').Chapter} */
export const worth = {
  id: 'worth',
  title: 'Savings and net worth',
  bars: ['dbp', 'dbpk', 'dbpks', 'dbp'],
  cut: 1600,
  cover: 'teal',
  effects: [{ sound: 'stamp', at: 1.5 }, { sound: 'right', at: 4 }],
  when: story => Boolean(readingOf(story) || investedPart(story)),
  from: ({ width, height }) => [width * 0.7, height * 0.8],

  say: (story) => {
    const reading = readingOf(story);
    const part = investedPart(story);
    return [
      headline(story),
      ...(reading && story.amounts ? [`Net worth ${readBy(story)}: ${story.money(reading.end)}.`] : []),
      ...(story.invested && part ? [`${part} ${investedCaption(story)}.`] : []),
    ];
  },

  draw: (stage) => {
    const { story, layout, type, t, moment } = stage;
    const { wide, short, width, height, margin, top, head, body, unit } = layout;
    const reading = readingOf(story);
    /** @type {Shape[]} */
    const shapes = [{ path: block(0, 0, width, height), colour: COLOURS.mint }];
    /** @type {Mark[]} */
    const marks = [...type.words(headline(story), margin, top + head * (wide ? 0.4 : 0.3), head, wide ? width * 0.3 : width - margin * 2, t - 0.9)];

    const end = reading ? reading.end : story.invested?.amount ?? 0;
    const start = reading?.start ?? null;
    const middle = centre(story);
    const drawn = end > 0 && (start == null || start > 0) && Boolean(middle || !reading);
    const largest = Math.max(end, start ?? 0, 1e-9);
    const frame = wide
      ? { x: width * 0.67, y: height * (short ? 0.62 : 0.56), radius: height * (short ? 0.56 : 0.49) }
      : { x: width * 0.6, y: height * 0.66, radius: Math.min(width * 0.52, height * 0.27) };
    const drift = 5 * unit;
    const x = frame.x + drift * Math.sin(moment.drift * 0.7);
    const y = frame.y + drift * Math.cos(moment.drift * 0.55);
    const scale = frame.radius / Math.sqrt(largest);

    const invested = reading && investedCircle(stage, { ...frame, scale, drawn });

    if (drawn) {
      const now = scale * Math.sqrt(end);
      const before = start == null ? 0 : scale * Math.sqrt(start);
      const arrive = spring(t - 0.7, 0.55, 0.72);
      const current = mix(before || now, now, spring(t - 2, 0.5, 0.7)) * arrive;
      if (before && end >= /** @type {number} */ (start)) {
        shapes.push({ path: disc(x, y, current), colour: GROWTH, amount: end });
        shapes.push({ path: disc(x, y, before * arrive), colour: COLOURS.deep, amount: start ?? 0 });
      } else {
        if (before) shapes.push({ path: disc(x, y, before * arrive), colour: COLOURS.mist, amount: start ?? 0 });
        shapes.push({ path: disc(x, y, current), colour: COLOURS.deep, amount: end });
      }
      const inner = before ? Math.min(now, before) : now;
      const holder = inner > frame.radius * 0.6 ? inner : frame.radius;
      const left = Math.max(x - holder * 0.8, margin);
      const room = Math.min(x + holder * 0.86, width - margin * 0.6) - left;
      const startText = start != null && story.amounts ? `${story.money(start)} at the start` : null;
      if (middle) {
        const size = type.fit(middle.number, layout.number * (wide ? 0.9 : 0.8), 350, room);
        const caption = startText && holder !== inner ? `${middle.caption}, ${startText}` : middle.caption;
        const edge = invested?.edge;
        // The small circle comes in below the caption, never behind it.
        const lowest = edge && edge.right > left ? edge.top - body * 2.3 : FAR;
        const numberY = Math.min(y + size * 0.2, lowest);
        marks.push(
          ...type.words(middle.number, left, numberY, size, FAR, t - 2, { weight: 350 }),
          ...type.body(caption, left, numberY + body * 1.7, body, room, t - 2.3),
        );
      }
      if (startText && holder === inner) {
        const size = body * 0.94;
        const radius = inner - size * 1.7;
        const half = type.width(startText, size, 500, 'text') / 2 / radius;
        marks.push({
          text: startText, x, y, size, weight: 500, face: 'text',
          alpha: smooth((t - 1.3) / 0.4),
          arc: { x, y, radius, angle: -Math.PI * 0.62 - half },
        });
      }
    } else if (reading) {
      marks.push(...inWords(stage, reading));
    }
    if (invested) {
      shapes.push(...invested.shapes);
      marks.push(...invested.marks);
    }
    return { shapes, marks };
  },
};
