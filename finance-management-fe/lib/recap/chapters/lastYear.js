// @ts-check
import { COLOURS } from '../colour';
import { between, block, levelAt, under } from '../geometry';
import { spring } from '../motion';
import { percentOf } from '../wording';
import { FAR } from './shared';

/** @typedef {import('../types').Story} Story */

/** @param {Story} story */
const sentences = (story) => {
  const { amounts, money, income, expense, covers } = story;
  const prior = /** @type {NonNullable<Story['prior']>} */ (story.prior);
  const then = covers ? `in the same months of ${prior.year}` : `in ${prior.year}`;
  const size = (/** @type {number} */ change, /** @type {number} */ base) =>
    amounts ? money(Math.abs(change)) : percentOf(Math.abs(change), base);
  const spent = expense - prior.expense;
  const earned = income - prior.income;
  const spentSize = size(spent, prior.expense);
  const earnedSize = size(earned, prior.income);
  const { moved } = prior;
  const from = moved && (amounts ? money(moved.from) : percentOf(moved.from, prior.expense));
  const to = moved && (amounts ? money(moved.to) : percentOf(moved.to, expense));
  const lines = [spent === 0 ? `As much went out as ${then}.` : `${spentSize} ${spent > 0 ? 'more' : 'less'} went out than ${then}.`];
  if (earned === 0) lines.push('The same came in.');
  else if (earnedSize) lines.push(`${earnedSize} ${earned > 0 ? 'more' : 'less'} came in.`);
  if (moved && from && to && from !== to) {
    lines.push(`${moved.name} changed the most, from ${from} to ${to}${amounts ? '' : ' of what went out'}.`);
  }
  return lines;
};

/** @type {import('../types').Chapter} */
export const lastYear = {
  id: 'lastYear',
  title: 'Next to the year before',
  bars: ['dbp', 'dbpk', 'dbpks', 'dbp'],
  cut: 1500,
  cover: 'rose',
  effects: [{ sound: 'stamp', at: 2 }],
  when: ({ prior, expense }) => prior !== null && prior.expense > 0 && expense > 0,
  from: ({ width, height }) => [width * 0.5, height],
  say: sentences,

  draw: ({ story, layout, type, t }) => {
    const { wide, width, height, bottom, margin, top, body, head } = layout;
    const prior = /** @type {NonNullable<Story['prior']>} */ (story.prior);
    const count = story.months.length;
    const middle = height * 0.6;
    const scale = (height * (wide ? 0.36 : 0.3)) / Math.max(story.highest, ...prior.months);
    const up = spring(t - 0.8, 0.55, 0.75);
    const down = spring(t - 1.3, 0.55, 0.75);
    const spent = story.months.map(m => m.expense);

    const [first, ...others] = sentences(story);
    const early = !story.standout || story.standout.index < count / 2;
    const x = wide && early ? width * 0.42 : margin;
    const room = wide ? width * 0.58 - margin : width - margin * 2;
    const title = type.words(first, x, top + head * (wide ? -0.1 : 0.3), head, room, t - 1);
    const rest = others.join(' ');

    // The two totals share a size and stand on either side of the line between the years.
    const depth = Math.min(story.usual, prior.expense / count) * scale;
    const size = Math.max(Math.min(head * 0.95, depth * 0.42), body);
    const total = (/** @type {number} */ year, /** @type {number} */ amount, /** @type {number} */ y, /** @type {number} */ since) => {
      const after = type.width(`${year}  `, body, 450, 'text');
      return [
        ...type.body(String(year), margin, y, body, FAR, since),
        ...(story.amounts
          ? type.words(story.money(amount), margin + after, y, type.fit(story.money(amount), size, 400, width - margin * 2 - after), FAR, since - 0.1)
          : []),
      ];
    };
    return {
      shapes: [
        { path: block(0, 0, width, height), colour: COLOURS.blush, warm: true },
        { path: under(spent, (u, v) => [(u / count) * width, middle - v * scale * up]), colour: COLOURS.rose, warm: true, amount: story.expense },
        {
          path: between(count, () => 0, u => levelAt(prior.months, u), (u, v) => [(u / count) * width, middle + v * scale * down]),
          colour: COLOURS.wine,
          amount: prior.expense,
        },
      ],
      marks: [
        ...title,
        ...total(story.year, story.expense, middle - Math.max(12, depth * 0.24), t - 2),
        ...total(prior.year, prior.expense, middle + Math.max(size * 1.1, Math.min(depth * 0.55, depth * 0.3 + size * 0.7)), t - 2.5),
        ...(wide
          ? type.body(rest, x, title.end + body * 2.1, body, room, t - 3.2)
          : type.body(rest, margin, bottom - margin * 1.2, body, room, t - 3.2, { up: true })),
      ],
    };
  },
};
