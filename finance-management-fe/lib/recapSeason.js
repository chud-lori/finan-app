// @ts-check

// December tells the year so far and January the finished one, so each month is dismissed separately.
/** @param {Date} now @returns {string|null} */
export const recapSeasonKey = (now) => {
  const month = now.getMonth();
  return month === 11 || month === 0 ? `year_recap_hidden_${now.getFullYear()}_${month + 1}` : null;
};

/** @param {Date} [now] @returns {boolean} */
export const shouldOfferRecap = (now = new Date()) => {
  const key = recapSeasonKey(now);
  if (!key) return false;
  try { return localStorage.getItem(key) === null; } catch { return true; }
};

/** @param {Date} [now] */
export const hideRecap = (now = new Date()) => {
  const key = recapSeasonKey(now);
  if (!key) return;
  try { localStorage.setItem(key, '1'); } catch {}
};
