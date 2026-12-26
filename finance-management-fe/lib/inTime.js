// @ts-check

/**
 * Rejects when the request has not answered in time, so something waiting on it can move on.
 * @template T
 * @param {Promise<T>} request @param {number} [ms] @returns {Promise<T>}
 */
export const inTime = (request, ms = 5000) =>
  Promise.race([request, new Promise((_, reject) => { setTimeout(() => reject(new Error('Timed out')), ms); })]);
