// @ts-check

/**
 * The patch for an edited goal: only what the user changed since `goal`, the goal as the form opened with it.
 * `newest` is the goal as it is now, which may have been topped up since.
 * @param {{ description: string, price: number, savedAmount?: number, achieve?: number }} goal
 * @param {{ description: string, price: number, savedAmount: number }} edit
 * @param {{ price: number, savedAmount?: number }} [newest]
 */
export function goalPatch(goal, edit, newest = goal) {
  const description = edit.description.trim();
  /** @type {{ description?: string, price?: number, savedAmount?: number, achieve?: number }} */
  const patch = {};
  if (description !== goal.description) patch.description = description;
  if (edit.price !== goal.price) patch.price = edit.price;
  if (edit.savedAmount !== (goal.savedAmount ?? 0)) patch.savedAmount = edit.savedAmount;

  // Follows the amounts only when they cross the target, so a goal marked done by hand stays done.
  const saved = newest.savedAmount ?? 0;
  const reached = (patch.savedAmount ?? saved) >= (patch.price ?? newest.price);
  if (reached !== saved >= newest.price) patch.achieve = reached ? 1 : 0;
  return patch;
}
