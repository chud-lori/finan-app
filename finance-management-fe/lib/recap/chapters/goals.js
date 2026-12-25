// @ts-check
import { COLOURS } from '../colour';
import { block } from '../geometry';
import { clamp, spring } from '../motion';
import { percentOf } from '../wording';
import { FAR } from './shared';

/** @typedef {import('../types').Story} Story @typedef {import('../types').StoryGoal} Goal */

/** @param {Story} story @param {Goal} goal */
const numberFor = ({ amounts, money }, { saved, target, reached }) =>
  amounts ? money(saved) : reached ? '100%' : percentOf(Math.max(0, saved), target) ?? '0%';

/** @param {Story} story @param {Goal} goal */
const captionFor = ({ amounts, money }, { target, reached }) => {
  if (reached) return 'Reached';
  return amounts ? `set aside of ${money(target)}` : 'set aside';
};

/** @type {import('../types').Chapter} */
export const goals = {
  id: 'goals',
  title: 'Goals',
  bars: ['dbp', 'dbpk', 'dbpks', 'dbp'],
  cut: 1700,
  cover: 'deep',
  effects: [{ sound: 'stamp', at: 2 }, { sound: 'right', at: 2.5 }],
  when: story => story.goals.length > 0,
  from: ({ wide, width, height }) => wide ? [width * 0.67, height * 0.56] : [width * 0.6, height * 0.66],

  say: story => [
    'Your goals today.',
    ...story.goals.map(goal => goal.reached
      ? `${goal.name}: reached${story.amounts ? `, ${story.money(goal.saved)}` : ''}.`
      : `${goal.name}: ${numberFor(story, goal)} ${captionFor(story, goal)}.`),
  ],

  draw: ({ story, layout, type, t, moment }) => {
    const { wide, short, width, height, bottom, margin, top, body, head } = layout;
    const count = story.goals.length;
    const row = height / count;
    /** @type {import('../types').Shape[]} */
    const shapes = [{ path: block(0, 0, width, height), colour: COLOURS.pale }];
    /** @type {import('../types').Mark[]} */
    const marks = [];
    const room = width - margin * 2;
    const heading = top - (short ? 14 : 0);

    story.goals.forEach((goal, i) => {
      const y = i * row;
      const odd = i % 2 === 1;
      const k = spring(t - 1 - i * 0.5, 0.45, 0.8);
      const full = goal.part >= 1;
      const reach = width * goal.part * (full ? k : Math.min(k, 1 / Math.max(goal.part, 1e-9)));
      const wave = full || goal.part === 0 ? 0 : Math.min(width * (wide ? 0.018 : 0.035), width * goal.part * 0.5, width * (1 - goal.part) * 0.9);
      const settled = full && k > 0.999;
      if (odd) shapes.push({ path: block(0, y, width, row + 1), colour: COLOURS.mint });
      /** @type {import('../types').Point[]} */
      const side = settled ? [[width, y], [width, y + row]] : Array.from({ length: 33 }, (_, j) => [
        reach + wave * Math.sin((j / 32) * 2 * Math.PI + 0.6 + moment.drift * 0.5) * clamp(k),
        y + (row * j) / 32,
      ]);
      shapes.push({
        path: { points: [[0, y], ...side, [0, y + row]] },
        colour: odd ? COLOURS.deep : COLOURS.teal,
        amount: goal.part,
      });

      const last = i === count - 1;
      const foot = Math.min(y + row - (last ? Math.max(margin, 26) : margin * (count > 2 ? 0.6 : 0.9)), last ? bottom - Math.max(margin * 0.8, 20) : FAR);
      const since = t - 1.6 - i * 0.5;
      const number = numberFor(story, goal);
      const inside = Math.max(width * goal.part - wave - margin - 12, width * 0.4);
      const size = type.fit(number, Math.min(layout.number * (wide ? 0.86 : 0.8), row * 0.24), 350, full ? room : inside);
      const nameSize = Math.max(14, Math.min(head, row * 0.13));
      const numberY = foot - body * 1.75;
      const nameY = numberY - size * 0.98;
      // A low window leaves room for the names but not for a heading above them.
      if (i === 0 && nameY - nameSize > heading + body * 0.5) {
        marks.push(...type.body('Your goals today', margin, heading, body * 1.05, width, t - 0.8));
      }
      marks.push(
        ...type.body(captionFor(story, goal), margin, foot, body, room, since - 0.3),
        ...type.words(number, margin - size * 0.03, numberY, size, FAR, since, { weight: 350 }),
        ...type.words(type.cut(goal.name, nameSize, 400, room), margin, nameY, nameSize, FAR, since - 0.5),
      );
    });
    return { shapes, marks };
  },
};
