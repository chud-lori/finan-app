// @ts-check
import { capitalizeFirst, toCents } from '@/lib/format';

/** @typedef {{ description?: string, category: string, amount: number }} Entry */

/**
 * One row per description, highest total first. With entries missing, a count or a sum would be wrong, so every entry keeps its own row.
 * @param {Entry[]} entries @param {boolean} complete
 */
export const groupEntries = (entries, complete) => {
  /** @type {Map<string | number, { text: string, count: number, total: number }>} */
  const rows = new Map();
  entries.forEach(({ description, category, amount }, i) => {
    const text = description?.trim() || capitalizeFirst(category);
    const key = complete ? text.toLowerCase() : i;
    const row = rows.get(key) ?? { text, count: 0, total: 0 };
    rows.set(key, { ...row, count: row.count + 1, total: toCents(row.total + amount) });
  });
  return [...rows.values()].sort((a, b) => b.total - a.total);
};
