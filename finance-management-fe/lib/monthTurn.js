// @ts-check
export const MONTH_TURN_DAYS = 7;

// Day of the month on the viewer's calendar, not UTC's, so the slot turns over at their midnight.
/** @param {Date} now @param {string} [timeZone] @returns {number} */
export function dayOfMonthIn(now, timeZone) {
  return Number(new Intl.DateTimeFormat('en-US', { timeZone, day: 'numeric' }).format(now));
}

/** @param {Date} now @param {string} [timeZone] @param {number} [days] @returns {boolean} */
export function isMonthTurn(now, timeZone, days = MONTH_TURN_DAYS) {
  return dayOfMonthIn(now, timeZone) <= days;
}

/** @param {Date} now @returns {string|null} */
export const monthRecapKey = (now) =>
  isMonthTurn(now) ? `month_recap_hidden_${now.getFullYear()}_${now.getMonth() + 1}` : null;

/** @param {Date} [now] @returns {boolean} */
export const shouldOfferMonthRecap = (now = new Date()) => {
  const key = monthRecapKey(now);
  if (!key) return false;
  try { return localStorage.getItem(key) === null; } catch { return true; }
};

/** @param {Date} [now] */
export const hideMonthRecap = (now = new Date()) => {
  const key = monthRecapKey(now);
  if (!key) return;
  try { localStorage.setItem(key, '1'); } catch {}
};
