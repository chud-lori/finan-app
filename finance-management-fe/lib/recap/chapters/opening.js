// @ts-check
import { COLOURS, incomeShades } from '../colour';
import { ringFields, swing } from '../geometry';
import { corner } from '../layout';
import { spring } from '../motion';
import { plural } from '../wording';
import { FAR, hero } from './shared';

/** @typedef {import('../types').Story} Story */

export const CAME_IN = 'came in. It fills this whole screen.';

/** @param {Story} story */
const recorded = ({ transactions, covers, count }) =>
  `You recorded ${count(transactions)} ${plural(transactions, 'transaction')}${covers ? `, ${covers}` : ''}.`;

/** @type {import('../types').Chapter} */
export const opening = {
  id: 'opening',
  title: 'Your year',
  bars: ['d', 'db', 'dbp', 'dbp'],
  cut: 900,
  effects: [{ sound: 'tick', at: 0.3, length: 2.2 }, { sound: 'stamp', at: 4 }],
  when: () => true,
  say: story => [
    story.inProgress ? `Your ${story.year} so far.` : `Your ${story.year}.`,
    recorded(story),
    ...(story.amounts && story.income > 0 ? [`${story.money(story.income)} came in.`] : []),
  ],

  draw: (stage) => {
    const { story, layout, type, t, moment } = stage;
    const { wide, short, width, height, margin, top, foot, body } = layout;
    const shades = incomeShades(story.months.length);
    const grown = story.months.map((month, i) => {
      const share = story.income > 0 ? month.income / story.income : 1 / story.months.length;
      return Math.max(0, spring(t - 0.15 - (i * 2) / story.months.length, 0.62, 0.7) * share);
    });
    const sum = grown.reduce((a, b) => a + b, 0);
    const fields = [
      ...grown.map((share, i) => ({ share: sum > 1 ? share / sum : share, colour: shades[i] })),
      { share: Math.max(0, 1 - sum), colour: COLOURS.paper, ink: COLOURS.paper },
    ];
    const seat = corner(layout);
    const start = { angle: seat.angle - 0.5, distance: seat.distance * 1.5 };
    const { shapes } = ringFields(layout, fields, u => swing(layout, start, seat, spring(u, 0.5, 0.8), moment.drift), t);

    const year = String(story.year);
    const room = width - margin * (wide ? 2 : 1.45);
    const size = Math.min(type.fit(year, 600, 300, room), height * (short ? 0.44 : 0.52));
    const baseline = top - (short ? 14 : 0) + body * (wide ? 0.4 : 1.6) + size * 0.76;
    const heading = story.inProgress ? 'Your year so far' : 'Your year in money';
    return {
      shapes,
      marks: [
        ...(wide ? [] : [{ text: heading, x: margin, y: top, size: body * 1.1, weight: 450, face: /** @type {const} */ ('text'), alpha: 1 }]),
        { text: year, x: margin - size * 0.045, y: baseline, size, weight: 300, face: 'display', alpha: 1 },
        ...(wide
          ? type.body(recorded(story), width - margin, foot + body * 1.6, body * 1.1, width * 0.44, t - 2.5, { right: true, up: true })
          : type.body(recorded(story), margin, baseline + body * 2.3, body * 1.1, width - margin * 2, t - 2.5)),
        ...(story.amounts && story.income > 0
          ? hero(stage, story.money(story.income), CAME_IN, { t: Math.min(t - 4, FAR) })
          : []),
      ],
    };
  },
};
