// @ts-check

// Handed over in memory: in the URL these would reach browser history and server logs.
/** @typedef {{ type: string, description: string, category: string, amount: number }} AddPrefill */

/** @type {AddPrefill | null} */
let pending = null;

/** @param {AddPrefill} prefill */
export const setAddPrefill = (prefill) => { pending = prefill; };

/** Reads the prefill once, so the next plain visit to the form starts empty. */
export const takeAddPrefill = () => {
  const prefill = pending;
  pending = null;
  return prefill;
};
