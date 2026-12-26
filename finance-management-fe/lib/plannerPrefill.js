// @ts-check

// Handed over in memory: in the URL these would reach browser history and server logs.
/** @typedef {{ monthly?: number, saved?: number, name?: string, target?: number, amount?: number }} PlannerPrefill */

/** @type {PlannerPrefill | null} */
let pending = null;

/** @param {PlannerPrefill | null | undefined} prefill */
export const setPlannerPrefill = (prefill) => { pending = prefill ?? null; };

/** Reads the prefill once, so the next plain visit to the planner starts empty. */
export const takePlannerPrefill = () => {
  const prefill = pending;
  pending = null;
  return prefill;
};
