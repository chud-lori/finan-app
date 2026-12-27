// @ts-check
import { toCents } from './format';

// Fills goals in the order given, capped at what each still needs so nothing is over-funded.

/**
 * @typedef {{ id: string, price?: number, savedAmount?: number }} SplitGoal
 * @param {SplitGoal|null|undefined} goal
 * @returns {number}
 */
export const remainingNeed = (goal) =>
  Math.max((Number(goal?.price) || 0) - (Number(goal?.savedAmount) || 0), 0);

/** @param {number} amount @param {SplitGoal[]|null|undefined} goals
 *  @returns {{ split: Record<string, number>, leftover: number }} */
export const suggestSplit = (amount, goals) => {
  let left = Math.max(toCents(Number(amount)) || 0, 0);
  /** @type {Record<string, number>} */
  const split = {};
  for (const g of goals || []) {
    if (left <= 0) break;
    const need = remainingNeed(g);
    if (need <= 0) continue;
    const give = Math.min(need, left);
    split[g.id] = give;
    left = toCents(left - give);
  }
  return { split, leftover: left };
};
