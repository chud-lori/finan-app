// @ts-check

const KEYS = ['username', 'currency', 'numberFormat', 'weekStartsOn', 'gam_health_ack_band'];
// Not keyed to an account id, so the next person here would inherit what the last one dismissed.
const PREFIXES = ['gam_budget_dismissed_', 'gam_streak_dismissed_', 'month_recap_hidden_', 'year_recap_hidden_'];

/**
 * Ends the session in this browser: forgets what was saved for the account, then opens the next page.
 * @param {string} [next]
 */
export const clearSession = (next = '/login') => {
  try {
    for (const key of Object.keys(localStorage)) {
      if (KEYS.includes(key) || PREFIXES.some((prefix) => key.startsWith(prefix))) localStorage.removeItem(key);
    }
  } catch {}
  // A full page load, because a client navigation would keep the last person's data in memory.
  window.location.replace(next);
};
