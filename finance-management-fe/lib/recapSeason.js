// @ts-check

// The banner runs through December for the year ending, and January for the one just ended.
/** @param {Date} now @returns {number|null} */
export const recapSeasonYear = (now) => {
  if (now.getMonth() === 11) return now.getFullYear();
  if (now.getMonth() === 0) return now.getFullYear() - 1;
  return null;
};

/** @param {number} year @returns {string} */
const key = (year) => `year_recap_seen_${year}`;

/** @param {number} year @returns {boolean} */
export const isRecapSeen = (year) => {
  try { return localStorage.getItem(key(year)) !== null; } catch { return false; }
};

/** @param {number} year */
export const markRecapSeen = (year) => {
  try { localStorage.setItem(key(year), '1'); } catch {}
};
