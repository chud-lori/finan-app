import { describe, it, expect } from 'vitest';
import { dailyAllowance } from './dailyAllowance';

const now = new Date(2026, 5, 11, 9); // 11 June: 20 days left with today
const june = { budget: 600, expense: 360, month: '2026-06', now };

describe('dailyAllowance', () => {
  it('spreads what is left of the budget over the days left, today included', () => {
    expect(dailyAllowance(june)).to.equal(12);
  });

  it('gives the last day of the month everything that is left', () => {
    expect(dailyAllowance({ ...june, now: new Date(2026, 5, 30, 23, 59) })).to.equal(240);
  });

  it('counts the days of the month it is in', () => {
    expect(dailyAllowance({ budget: 290, expense: 0, month: '2028-02', now: new Date(2028, 1, 1) })).to.equal(10);
  });

  it('rounds down, so spending it every day never passes the budget', () => {
    expect(dailyAllowance({ ...june, expense: 341 })).to.equal(12);
    expect(dailyAllowance({ ...june, budget: 2_469_800, expense: 0 })).to.equal(123_000);
  });

  it('keeps cents for a small amount, where the currency has them', () => {
    expect(dailyAllowance({ ...june, budget: 57, expense: 20, cents: true })).to.equal(1.85);
    expect(dailyAllowance({ ...june, budget: 57, expense: 45, cents: true })).to.equal(0.6);
    expect(dailyAllowance({ ...june, budget: 57, expense: 20 })).to.equal(1);
  });

  it('has no figure for another month', () => {
    expect(dailyAllowance({ ...june, month: '2026-05' })).to.equal(null);
    expect(dailyAllowance({ ...june, month: '2026-07' })).to.equal(null);
    expect(dailyAllowance({ ...june, month: undefined })).to.equal(null);
  });

  it('has no figure without a budget, or with nothing left of it', () => {
    expect(dailyAllowance({ ...june, budget: 0 })).to.equal(null);
    expect(dailyAllowance({ ...june, expense: 600 })).to.equal(null);
    expect(dailyAllowance({ ...june, expense: 700 })).to.equal(null);
    expect(dailyAllowance({ ...june, expense: 595 })).to.equal(null);
  });
});
