// @ts-check

/**
 * The patch for an edited goal: only what changed, so an untouched amount never overwrites a newer one.
 * @param {{ description: string, price: number, savedAmount?: number, achieve?: number }} goal
 * @param {{ description: string, price: number, savedAmount: number }} edit
 */
export function goalPatch(goal, edit) {
  const saved = goal.savedAmount ?? 0;
  const description = edit.description.trim();
  /** @type {{ description?: string, price?: number, savedAmount?: number, achieve?: number }} */
  const patch = {};
  if (description !== goal.description) patch.description = description;
  if (edit.price !== goal.price) patch.price = edit.price;
  if (edit.savedAmount !== saved) patch.savedAmount = edit.savedAmount;

  // Follows the amounts only when they cross the target, so a goal marked done by hand stays done.
  const reached = edit.savedAmount >= edit.price;
  if (reached !== saved >= goal.price) patch.achieve = reached ? 1 : 0;
  return patch;
}
