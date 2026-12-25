// @ts-check
import { COLOURS } from '../colour';
import { block } from '../geometry';
import { clamp, mix, spring } from '../motion';
import { picture } from './picture';

/** @typedef {import('../types').Layout} Layout @typedef {import('../types').Story} Story */

/** @param {Story} story */
const farewell = ({ year, inProgress }) => inProgress ? `That is your ${year} so far.` : `That was your ${year}.`;

// Where the picture rests, with room for the words and the buttons beside or under it.
/** @param {Layout} layout */
export const pictureBox = ({ width, height, wide, short, bare, margin, top, safe, bottom, unit }) => {
  if (wide) {
    const tall = height * (short ? 0.8 : 0.76);
    return {
      x: width * (short ? 0.56 : 0.54) + (width * 0.42 - tall * 0.75) / 2 - safe.right / 2,
      y: (height - tall) / 2 + (short ? 12 : 0),
      width: tall * 0.75,
      height: tall,
    };
  }
  const widest = (width - margin * 2) * (4 / 3);
  const highest = bare ? Math.min(widest, height * 0.68) : Math.min(bottom - top * 0.8 - 206, widest, height * 0.64);
  const below = bare ? 70 * unit : 214;
  return {
    x: margin,
    y: Math.max(top * 0.8, (bottom - highest - below) / 2),
    width: highest * 0.75,
    height: highest,
  };
};

/** @type {import('../types').Chapter} */
export const closing = {
  id: 'closing',
  title: 'The end',
  bars: ['dbpk', 'dbp', 'd'],
  cut: 1200,
  continues: ['label'],
  cover: 'pink',
  effects: [{ sound: 'right', at: 0.5 }],
  when: () => true,
  from: ({ width, height }) => [width * 0.5, height * 0.4],
  say: story => [farewell(story), 'The picture shows the shape of your year, with no amounts.'],

  draw: ({ story, layout, type, t, previous }) => {
    const { wide, short, width, height, margin, head, unit } = layout;
    const rest = pictureBox(layout);
    const continued = previous === 'label';
    const k = continued ? spring(t, 0.5, 0.84) : 1;
    const box = {
      x: rest.x * k,
      y: rest.y * k,
      width: mix(width, rest.width, k),
      height: mix(height, rest.height, k),
    };
    const rounding = 24 * Math.max(0.7, unit) * clamp(k);
    const x = wide ? Math.max(width * 0.09, margin) : margin;
    const y = wide ? height * (short ? 0.36 : 0.42) : rest.y + rest.height + head * 1.6;
    const room = wide ? rest.x - x - 20 : width - margin * 2;
    const size = type.fit(farewell(story), head * (wide ? 1.35 : 1.1), 350, room);
    return {
      shapes: [{ path: block(0, 0, width, height), colour: COLOURS.paper }],
      marks: type.words(farewell(story), x, y, size, width, t - 1.4, { weight: 350 }),
      inset: {
        path: { round: [box.x, box.y, box.width, box.height, rounding] },
        scene: picture(story, box, type, continued ? { t, screen: layout } : { t: t - 0.6 }),
      },
      buttons: [x, y + head * (wide ? 0.7 : 0.5)],
    };
  },
};
