// @ts-check
import { seat } from './geometry';

/** @typedef {import('./types').Layout} Layout */

const NO_INSETS = { top: 0, right: 0, bottom: 0, left: 0 };

// Every size in the story comes from the window: a wide composition, a short wide one, or a tall one.
/** @param {number} width @param {number} height @param {{ safe?: import('./types').Safe, bare?: boolean }} [options]
 *  @returns {Layout} */
export const layoutFor = (width, height, { safe = NO_INSETS, bare = false } = {}) => {
  const wide = width > height * 1.05;
  const short = wide && height < 520;
  const base = { width, height, wide, short, safe, bare };
  if (wide) {
    const unit = Math.min(width / 1440, height / 900);
    return {
      ...base,
      unit,
      margin: Math.max(30, 64 * unit, safe.left + 14, safe.right + 14),
      top: safe.top + (short ? 74 : Math.max(84, 128 * unit)),
      foot: height - safe.bottom - (short ? 58 : Math.max(76, 96 * unit)),
      bottom: height - safe.bottom,
      body: Math.max(15, 22 * unit),
      head: Math.max(24, 46 * unit),
      number: Math.max(50, 120 * unit),
    };
  }
  const unit = Math.min(width / 390, height / 760, 1.7);
  return {
    ...base,
    unit,
    margin: 26 * unit,
    top: safe.top + Math.max(92 * unit, height * 0.108),
    foot: height - safe.bottom - 84 * unit,
    bottom: height - safe.bottom,
    body: Math.max(15, 18 * unit),
    head: 30 * unit,
    number: 74 * unit,
  };
};

// The rings of the first chapters are centred just outside the lower left corner.
/** @param {Layout} layout */
export const corner = (layout) => seat(layout, -layout.width * 0.04, layout.height * 1.03);

// Pixels for one unit of money in the monthly edge.
/** @param {Layout} layout @param {number} highest */
export const monthScale = ({ height, wide }, highest) => (height * (wide ? 0.62 : 0.58)) / Math.max(highest, 1e-9);

/** @param {Layout} layout @param {number} highest */
export const labelScale = ({ height, wide, short }, highest) =>
  (height * (short ? 0.3 : wide ? 0.37 : 0.42)) / Math.max(highest, 1e-9);
