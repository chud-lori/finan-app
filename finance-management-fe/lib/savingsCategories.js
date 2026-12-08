// @ts-check
import { getGroupSummary } from '@/lib/api';

/** @typedef {{ group?: string, categories?: Array<{ name: string }> }} GroupSummaryRow */

// Which categories are savings is a property of the user, not of the month — the
// calendar was asking once per month view and burning the 30/min category limit.
/** @type {Promise<string[]>|null} */
let inflight = null;

/** @returns {Promise<string[]>} */
export function fetchSavingsCategories() {
  if (!inflight) {
    inflight = getGroupSummary()
      .then((/** @type {import('./api').ApiResponse} */ res) => {
        /** @type {GroupSummaryRow[]} */
        const groups = res?.data?.groups ?? [];
        const savings = groups.find((g) => g.group === 'savings');
        return (savings?.categories ?? []).map((c) => c.name);
      })
      .catch((/** @type {unknown} */ err) => { inflight = null; throw err; });
  }
  return /** @type {Promise<string[]>} */ (inflight);
}

/** @returns {void} */
export function invalidateSavingsCategories() {
  inflight = null;
}
