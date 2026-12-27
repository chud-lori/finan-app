// @ts-check
// One set of titles for the profile and the year in review.
export const HABIT_NAMES = new Map([
  ['steady_saver', ['Steady', 'Saver']],
  ['regular_saver', ['Regular', 'Saver']],
  ['careful_recorder', ['Careful', 'Recorder']],
  ['even_spender', ['Even', 'Spender']],
]);

/**
 * @typedef {{ key: string | null, months: number, monthsNeeded?: number, monthsAhead?: number, longestRun?: number,
 *   hasException?: boolean, hasIncome?: boolean, next: { key: string, need: number } | null }} Habit
 */

/** @param {string | null} key */
const nameOf = (key) => (key && HABIT_NAMES.get(key)?.join(' ')) || null;

/** @param {Habit} habit */
const reasonFor = ({ key, months, monthsAhead = 0, longestRun = 0, hasException }) => {
  if (key === 'careful_recorder') return `You recorded something ${longestRun} days in a row.`;
  if (key === 'even_spender') return `You spend about the same every month${hasException ? ', except one' : ''}.`;
  return `${monthsAhead} of your last ${months} months ended with money left.`;
};

/** The profile title, why the person has it, and what the next one takes. @param {Habit | null | undefined} habit */
export const describeHabit = (habit) => {
  if (!habit) return null;
  const { key, months, monthsNeeded, monthsAhead = 0, hasIncome, next } = habit;
  if (monthsNeeded) {
    return { title: null, reason: `Your first title comes after ${monthsNeeded} full months with entries. You have ${months}.`, next: null };
  }
  let step = null;
  if (next) {
    const name = nameOf(next.key);
    if (!hasIncome) step = `Next: ${name}. Record your income too, so the app can see what is left.`;
    else if (monthsAhead < next.need) {
      const even = next.key === 'steady_saver' ? ' and you spend about the same every month' : '';
      step = `Next: ${name}, when ${next.need} of ${months} months end with money left${even}.`;
    }
    else step = `Next: ${name}, when you spend about the same every month.`;
  }
  // Without an income the count of months with money left is always zero, so it explains nothing.
  const reason = !key && !hasIncome ? null : reasonFor(habit);
  return { title: nameOf(key), reason, next: step };
};
