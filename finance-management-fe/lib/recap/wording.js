// @ts-check

const RIGHT_TO_LEFT = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/;

// A right to left name is set apart, so the amount after it does not change places with it.
/** @param {string} name */
export const setApart = (name) => RIGHT_TO_LEFT.test(name) ? `\u2068${name}\u2069` : name;

/** @param {number} part @param {number} whole @returns {string|null} */
export const percentOf = (part, whole) => {
  if (!(whole > 0) || !Number.isFinite(part)) return null;
  const percent = (part / whole) * 100;
  if (percent > 0 && percent < 1) return 'under 1%';
  return `${percent < 100 ? Math.min(99, Math.round(percent)) : Math.round(percent)}%`;
};

/** @param {number|null} times */
export const describeTimes = (times) => {
  if (times == null || times < 1.3) return null;
  return times >= 1.85 && times < 2.25 ? 'about twice' : `${times.toFixed(1)} times`;
};

/** @param {number} count @param {string} thing */
export const plural = (count, thing) => count === 1 ? thing : `${thing}s`;
