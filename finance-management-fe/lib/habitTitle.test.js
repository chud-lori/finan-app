import { test, expect } from 'vitest';
import { describeHabit } from './habitTitle';

const base = { months: 12, monthsAhead: 6, longestRun: 4, hasException: false, hasIncome: true, next: { key: 'regular_saver', need: 9 } };

test('an older server sends no habit, so nothing is shown', () => {
  expect(describeHabit(undefined)).toBeNull();
});

test('too few months says how many are needed', () => {
  expect(describeHabit({ key: null, months: 1, monthsNeeded: 3, next: null }))
    .toEqual({ title: null, reason: 'Your first title comes after 3 full months with entries. You have 1.', next: null });
});

test('each title says why, and what the next one takes', () => {
  expect(describeHabit({ ...base, key: 'even_spender', hasException: true })).toEqual({
    title: 'Even Spender',
    reason: 'You spend about the same every month, except one.',
    next: 'Next: Regular Saver, when 9 of 12 months end with money left.',
  });
  expect(describeHabit({ ...base, key: 'careful_recorder', longestRun: 30 }).reason).toBe('You recorded something 30 days in a row.');
  const regular = { ...base, key: 'regular_saver', monthsAhead: 9, next: { key: 'steady_saver', need: 10 } };
  expect(describeHabit(regular).next).toBe('Next: Steady Saver, when 10 of 12 months end with money left and you spend about the same every month.');
  expect(describeHabit({ ...regular, monthsAhead: 10 }).next).toBe('Next: Steady Saver, when you spend about the same every month.');
  expect(describeHabit({ ...base, key: 'steady_saver', monthsAhead: 11, next: null }))
    .toEqual({ title: 'Steady Saver', reason: '11 of your last 12 months ended with money left.', next: null });
});

test('without income it asks for income instead of counting zero months', () => {
  expect(describeHabit({ ...base, key: null, monthsAhead: 0, hasIncome: false }))
    .toEqual({ title: null, reason: null, next: 'Next: Regular Saver. Record your income too, so the app can see what is left.' });
});
