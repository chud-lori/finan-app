// @ts-check

/** @param {number} x @param {number} [low] @param {number} [high] */
export const clamp = (x, low = 0, high = 1) => Math.min(high, Math.max(low, x));

/** @param {number} from @param {number} to @param {number} k */
export const mix = (from, to, k) => from + (to - from) * k;

/** @param {number} k */
export const smooth = (k) => {
  const x = clamp(k);
  return x * x * (3 - 2 * x);
};

// A damped spring from 0 to 1, solved for time t, so any frame can be drawn on its own.
/** @param {number} t @param {number} [frequency] @param {number} [damping] */
export const spring = (t, frequency = 0.62, damping = 0.74) => {
  if (t <= 0) return 0;
  const w = 2 * Math.PI * frequency;
  const d = w * Math.sqrt(1 - damping * damping);
  return 1 - Math.exp(-damping * w * t) * (Math.cos(d * t) + (damping * w / d) * Math.sin(d * t));
};

// A counting number stops at the true amount even when its spring overshoots.
/** @param {number} from @param {number} to @param {number} k */
export const countTo = (from, to, k) => k > 0.996 ? to : Math.round(mix(from, to, clamp(k)));
