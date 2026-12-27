// @ts-check

/** @param {string|null} username */
const key = (username) => `nudges_dismissed_${username ?? ''}`;

/** @param {Date} now */
const monthOf = (now) => `${now.getFullYear()}-${now.getMonth() + 1}`;

/** The nudges this user dismissed this month. @param {Date} [now] @returns {string[]} */
export function dismissedNudges(now = new Date()) {
  try {
    const saved = JSON.parse(localStorage.getItem(key(localStorage.getItem('username'))) ?? 'null');
    return saved?.month === monthOf(now) && Array.isArray(saved.ids) ? saved.ids : [];
  } catch { return []; }
}

/** @param {string} id @param {Date} [now] */
export function dismissNudge(id, now = new Date()) {
  const ids = [...new Set([...dismissedNudges(now), id])];
  try {
    localStorage.setItem(key(localStorage.getItem('username')), JSON.stringify({ month: monthOf(now), ids }));
  } catch {}
}
