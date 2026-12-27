const { expect } = require('chai');
const { buildYearRecap } = require('../services/ml/yearRecap');
const { longestRun, findStandout, pickLabel, pickHabit } = require('../services/ml/yearStory');

const month = (i, expense, income = 6400, byCategory = [{ category: 'food', total: expense, count: 2 }], year = 2026) => ({
  yearMonth: `${year}-${String(i + 1).padStart(2, '0')}`, income, expense, txCount: 2, byCategory,
});
const SPEND = [4100, 3720, 9050, 4020, 4340, 4650, 4310, 4280, 3650, 4480, 4300, 4400];
const travelInMarch = (total, i) => (i === 2
  ? [{ category: 'food', total: total - 4700, count: 2 }, { category: 'Travel', total: 4700, count: 3 }]
  : [{ category: 'food', total, count: 2 }]);
const full = SPEND.map((total, i) => month(i, total, 6400, travelInMarch(total, i)));

describe('ml/yearStory', () => {
  it('finds the longest run whatever the order, across a month end and a clock change', () => {
    expect(longestRun([])).to.equal(0);
    expect(longestRun(['2026-03-30', '2026-03-28', '2026-03-29', '2026-03-29', '2026-04-02'])).to.equal(3);
    expect(longestRun(['2026-02-28', '2026-03-01'])).to.equal(2);
  });

  it('names the month that stood out and what caused it', () => {
    expect(findStandout(full)).to.deep.equal({
      yearMonth: '2026-03', amount: 9050, usual: 4305, cause: { category: 'travel', amount: 4700 },
    });
  });

  it('gives no cause when no category explains the rise', () => {
    const spread = ['a', 'b', 'c'].map((category) => ({ category, total: 3000, count: 1 }));
    const flat = ['a', 'b', 'c'].map((category) => ({ category, total: 1000, count: 1 }));
    const months = [month(0, 3000, 0, flat), month(1, 9000, 0, spread), month(2, 3000, 0, flat)];
    expect(findStandout(months).cause).to.equal(null);
  });

  it('gives no cause when two categories share the rise equally', () => {
    const of = (total) => ['a', 'b'].map((category) => ({ category, total, count: 1 }));
    const months = [month(0, 2000, 0, of(1000)), month(1, 8000, 0, of(4000)), month(2, 2000, 0, of(1000))];
    expect(findStandout(months).cause).to.equal(null);
  });

  it('calls nothing even on the strength of two months', () => {
    const months = [month(0, 1000, 1500), month(1, 1200, 1500), month(2, 9000, 9100)];
    expect(pickLabel(months, 0).key).to.equal('regular_saver');
    expect(pickLabel(months.map((m) => ({ ...m, income: 0 })), 0)).to.equal(null);
  });

  it('names no month when two are close or nothing was spent', () => {
    expect(findStandout([month(0, 1000), month(1, 990), month(2, 500)])).to.equal(null);
    expect(findStandout([month(0, 0), month(1, 0), month(2, 500)])).to.equal(null);
  });

  it('gives the profile title and what the next one takes', () => {
    expect(pickHabit(full.slice(0, 2), 0)).to.deep.equal({ key: null, months: 2, monthsNeeded: 3, next: null });
    expect(pickHabit(full, 5)).to.include({ key: 'steady_saver', next: null, monthsAhead: 11, longestRun: 5, hasException: true });
    const uneven = [1000, 5000, 3000, 6000].map((v, i) => month(i, v));
    expect(pickHabit(uneven, 0)).to.deep.include({ key: 'regular_saver', next: { key: 'steady_saver', need: 4 } });
    const behind = uneven.map((m, i) => ({ ...m, income: i ? 0 : 6400 }));
    expect(pickHabit(behind, 0)).to.deep.include({ key: null, monthsAhead: 1, hasIncome: true, next: { key: 'regular_saver', need: 3 } });
    expect(pickHabit(uneven.map((m) => ({ ...m, income: 0 })), 30)).to.include({ key: 'careful_recorder', hasIncome: false });
  });

  it('asks for whole months that really reach the share', () => {
    for (let count = 3; count <= 12; count += 1) {
      const need = pickHabit(Array.from({ length: count }, (_, i) => month(i, 1000 * (i + 1), 0)), 0).next.need;
      const reach = (ahead) => pickHabit(Array.from({ length: count }, (_, i) => month(i, 1000 * (i + 1), i < ahead ? 1e6 : 0)), 0).key;
      expect([reach(need - 1), reach(need)], `${count} months`).to.deep.equal([null, 'regular_saver']);
    }
  });

  it('labels only what the months support', () => {
    expect(pickLabel(full, 0)).to.deep.equal({ key: 'steady_saver', monthsAhead: 11, low: 3650, high: 4650, leavesOut: '2026-03' });
    const uneven = [1000, 5000, 3000, 6000].map((v, i) => month(i, v));
    expect(pickLabel(uneven, 0).key).to.equal('regular_saver');
    const behind = uneven.map((m) => ({ ...m, income: 0 }));
    expect(pickLabel(behind, 21).key).to.equal('careful_recorder');
    expect(pickLabel(behind, 20)).to.equal(null);
    expect(pickLabel(full.map((m) => ({ ...m, income: 0 })), 0).key).to.equal('even_spender');
    expect(pickLabel([0, 1, 2].map((i) => month(i, 0, 0)), 0)).to.equal(null);
  });

  it('adds up: named categories plus the rest equal spending', () => {
    const names = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
    const months = [0, 1, 2].map((i) => month(i, 28.7, 100, names.map((category, k) => ({ category, total: (k + 1) * 1.025, count: 1 }))));
    const { story, topCategories } = buildYearRecap({ year: 2026, months });
    expect(topCategories).to.have.length(5);
    expect(topCategories.reduce((sum, c) => sum + c.total, 0) + story.otherSpending).to.be.closeTo(story.expense, 0.001);
  });

  it('compares with last year only when every month is there', () => {
    const before = full.map((m) => ({ ...m, yearMonth: m.yearMonth.replace('2026', '2025') }));
    expect(buildYearRecap({ year: 2026, months: full, priorMonths: before }).story.prior).to.include({ year: 2025, expense: 55300 });
    expect(buildYearRecap({ year: 2026, months: full, priorMonths: before.slice(1) }).story.prior).to.equal(null);
  });

  it('leaves out what the user never recorded', () => {
    const { story } = buildYearRecap({ year: 2026, months: full });
    expect(story).to.deep.include({ invested: null, netWorth: null, projects: [], goals: [], prior: null });
  });
});
