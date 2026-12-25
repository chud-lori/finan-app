// @ts-check
import { COLOURS } from '../colour';
import { between, levelAt, under } from '../geometry';
import { smooth, spring } from '../motion';

/** @typedef {import('../types').Stage} Stage @typedef {import('../types').Story} Story
 *  @typedef {import('../types').TextMark} TextMark @typedef {import('../types').Layout} Layout */

export const FAR = 1e5;

/** @param {string} text */
export const sentence = (text) => text.charAt(0).toUpperCase() + text.slice(1);

// The big number at the foot of the first two chapters. It keeps one size while it changes.
/** @param {Stage} stage @param {string} number @param {string} caption
 *  @param {{ t: number, widest?: string, room?: number, captionAlpha?: number }} options @returns {TextMark[]} */
export const hero = ({ layout, type }, number, caption, { t, widest = number, room = FAR, captionAlpha = 1 }) => {
  if (t <= 0) return [];
  const { wide, width, margin, foot, body } = layout;
  const space = Math.min(room, wide ? width * 0.46 : width - margin * 2);
  const size = Math.min(type.fit(widest, layout.number, 350, space), type.fit(number, layout.number, 350, space));
  return [
    ...type.words(number, margin - size * 0.03, foot, size, FAR, t, { weight: 350, role: 'hero' }),
    ...type.body(caption, margin, foot + body * 1.6, body, width - margin * 2, t - 0.25, { role: 'hero' })
      .map(mark => ({ ...mark, alpha: mark.alpha * captionAlpha })),
  ];
};

// Words along the outside of a ring, starting at the left margin.
/** @param {Layout} layout @param {import('../geometry').Ring} ring @param {number} radius @param {string} text
 *  @param {number} size @param {number} t @returns {TextMark} */
export const onRing = ({ margin }, ring, radius, text, size, t) => {
  const y = ring.y - Math.sqrt(Math.max(0, radius * radius - (margin - ring.x) ** 2));
  const angle = Math.atan2(y - ring.y, margin - ring.x) - (1 - spring(t, 0.6, 0.8)) * 0.1;
  return {
    text, size, x: margin, y,
    weight: 500,
    face: 'text',
    alpha: smooth((t - 0.15) / 0.4),
    arc: { x: ring.x, y: ring.y, radius, angle },
  };
};

// Spending under the edge, what stayed between it and the income, and any month that went past.
/** @param {Story} story @param {(position: number, value: number) => import('../types').Point} at
 *  @param {import('../types').Path} ground @param {{ income?: (value: number) => number, joined?: number }} [options]
 *  @returns {import('../types').Shape[]} */
export const hills = (story, at, ground, { income = value => value, joined = 0 } = {}) => {
  const spent = story.months.map(m => m.expense);
  const earned = story.months.map(m => income(m.income));
  const lower = (/** @type {number} */ u) => Math.min(levelAt(spent, u, joined), levelAt(earned, u, joined));
  return [
    { path: ground, colour: COLOURS.wine, warm: true },
    { path: under(spent, at, joined), colour: COLOURS.rose, warm: true, amount: story.expense },
    { path: under(earned, at, joined), colour: COLOURS.teal, amount: story.income },
    { path: between(spent.length, lower, () => 0, at), colour: COLOURS.pink, warm: true },
  ];
};

// The size and place of the two words of the label, shared with the closing picture that takes them over.
/** @param {Layout} layout @param {import('../types').Type} type @param {string[]} name */
export const labelPlace = ({ wide, short, width, height, margin, top, head }, type, name) => {
  const tallest = wide ? height * (short ? 0.27 : 0.25) : height * 0.15;
  const room = wide ? width * 0.56 - margin : width - margin * 1.8;
  const size = Math.min(tallest, ...name.map(word => type.fit(word, 400, 300, room)));
  return {
    size,
    x: margin - size * 0.04,
    y: top + head * (wide ? 0.4 : 0.3) + size * (wide ? 0.78 : 0.9),
    leading: size * 0.82,
  };
};
