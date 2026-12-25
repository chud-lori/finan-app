const { expect } = require('chai');
const { buildYearRecap, rollUpCategories, monthLabel, MIN_MONTHS } = require('../services/ml/yearRecap');

const month = (yearMonth, expense, income = 10_000_000, byCategory = [], txCount = 10) => ({
  yearMonth, income, expense, txCount, byCategory,
});

const twelve = (year, expense = 5_000_000) =>
  Array.from({ length: 12 }, (_, i) =>
    month(`${year}-${String(i + 1).padStart(2, '0')}`, expense, 10_000_000, [
      { category: 'food', total: expense * 0.5, count: 10 },
      { category: 'transport', total: expense * 0.3, count: 5 },
    ]));

describe('services/ml/yearRecap — buildYearRecap', () => {
  describe('not-enough-history guard', () => {
    it(`is unavailable below ${MIN_MONTHS} complete months`, () => {
      const r = buildYearRecap({ year: 2026, months: [month('2026-01', 1_000), month('2026-02', 1_000)] });
      expect(r.available).to.equal(false);
      expect(r.monthsCovered).to.equal(2);
      expect(r.tiles).to.be.an('array').that.is.empty;
      expect(r.narrative).to.be.an('array').that.is.empty;
      expect(r.reason).to.be.a('string');
    });

    it('becomes available at the threshold', () => {
      const months = Array.from({ length: MIN_MONTHS }, (_, i) =>
        month(`2026-0${i + 1}`, 1_000_000, 2_000_000, [{ category: 'food', total: 1_000_000, count: 3 }]));
      expect(buildYearRecap({ year: 2026, months }).available).to.equal(true);
    });
  });

  describe('totals and coverage', () => {
    it('sums every complete month and reports the span', () => {
      const r = buildYearRecap({ year: 2026, months: twelve(2026) });
      expect(r.available).to.equal(true);
      expect(r.monthsCovered).to.equal(12);
      expect(r.partial).to.equal(false);
      expect(r.income).to.equal(undefined); // totals ride on tiles, never the top level
      const byKey = Object.fromEntries(r.tiles.map((t) => [t.key, t]));
      expect(byKey.income.value).to.equal(120_000_000);
      expect(byKey.expense.value).to.equal(60_000_000);
      expect(byKey.net.value).to.equal(60_000_000);
      expect(byKey.savingsRate.value).to.equal(50);
    });

    it('marks a part-year as partial and says so', () => {
      const r = buildYearRecap({ year: 2026, months: twelve(2026).slice(0, 5) });
      expect(r.partial).to.equal(true);
      expect(r.monthsCovered).to.equal(5);
      expect(r.coverage).to.deep.equal(['2026-01', '2026-02', '2026-03', '2026-04', '2026-05']);
      expect(r.narrative[0]).to.contain('5 complete months');
    });
  });

  describe('year-over-year, which must compare like with like', () => {
    it('compares only the months the current span covers', () => {
      // Five months this year at 2M each, against a FULL prior year at 1M a month.
      // The honest comparison is 10M vs 5M, never 10M vs 12M.
      const r = buildYearRecap({
        year: 2026,
        months: twelve(2026, 2_000_000).slice(0, 5),
        priorMonths: twelve(2025, 1_000_000),
      });
      const expenseTile = r.tiles.find((t) => t.key === 'expense');
      expect(expenseTile.value).to.equal(10_000_000);
      expect(expenseTile.baseline).to.equal(5_000_000);
      expect(r.narrative.join(' ')).to.contain('100% more than the same months last year');
    });

    it('withholds the comparison when the prior year has fewer of those months', () => {
      const r = buildYearRecap({
        year: 2026,
        months: twelve(2026, 2_000_000),
        priorMonths: twelve(2025, 1_000_000).slice(0, 4),
      });
      const expenseTile = r.tiles.find((t) => t.key === 'expense');
      expect(expenseTile.baseline).to.equal(null);
      expect(expenseTile.tone).to.equal('neutral');
      expect(r.narrative.join(' ')).to.not.contain('last year');
    });

    it('says nothing about a change below the materiality floor', () => {
      const r = buildYearRecap({
        year: 2026,
        months: twelve(2026, 5_000_000),
        priorMonths: twelve(2025, 5_000_100),
      });
      expect(r.narrative.join(' ')).to.contain('close to the same months last year');
    });
  });

  describe('categories', () => {
    it('rolls categories up across months and ranks them', () => {
      const r = buildYearRecap({ year: 2026, months: twelve(2026) });
      expect(r.topCategories[0].category).to.equal('food');
      expect(r.topCategories[0].total).to.equal(30_000_000);
      expect(r.topCategories[0].count).to.equal(120);
      expect(r.topCategories[0].share).to.equal(50);
      expect(r.topCategories).to.have.length.at.most(5);
    });

    it('merges categories that differ only by case', () => {
      const rolled = rollUpCategories([
        month('2026-01', 100, 0, [{ category: 'Food', total: 100, count: 1 }]),
        month('2026-02', 100, 0, [{ category: 'food', total: 100, count: 1 }]),
      ]);
      expect(rolled).to.have.length(1);
      expect(rolled[0].category).to.equal('food');
      expect(rolled[0].total).to.equal(200);
      expect(rolled[0].count).to.equal(2);
    });
  });

  describe('heaviest and lightest month', () => {
    it('picks them out and ignores months with no spend', () => {
      const months = [
        month('2026-01', 1_000_000, 5_000_000, [{ category: 'food', total: 1_000_000, count: 1 }]),
        month('2026-02', 9_000_000, 5_000_000, [{ category: 'food', total: 9_000_000, count: 1 }]),
        month('2026-03', 0, 5_000_000, []),
        month('2026-04', 3_000_000, 5_000_000, [{ category: 'food', total: 3_000_000, count: 1 }]),
      ];
      const r = buildYearRecap({ year: 2026, months });
      const byKey = Object.fromEntries(r.tiles.map((t) => [t.key, t]));
      expect(byKey.busiestMonth.text).to.equal('February');
      expect(byKey.busiestMonth.value).to.equal(9_000_000);
      expect(r.narrative.join(' ')).to.contain('January was your lightest');
    });
  });

  describe('net worth', () => {
    it('reports growth across the year', () => {
      const r = buildYearRecap({ year: 2026, months: twelve(2026), netWorth: { start: 100_000_000, end: 150_000_000 } });
      expect(r.narrative.join(' ')).to.contain('net worth grew 50%');
      const nw = r.tiles.find((t) => t.key === 'netWorth');
      expect(nw.value).to.equal(150_000_000);
      expect(nw.baseline).to.equal(100_000_000);
      expect(nw.tone).to.equal('positive');
    });

    it('quotes no percentage without a starting reading', () => {
      const r = buildYearRecap({ year: 2026, months: twelve(2026), netWorth: { start: null, end: 150_000_000 } });
      expect(r.narrative.join(' ')).to.not.contain('net worth grew');
      expect(r.tiles.find((t) => t.key === 'netWorth').baseline).to.equal(null);
    });
  });

  describe('narrative discipline', () => {
    it('keeps raw amounts out of the narrative', () => {
      const r = buildYearRecap({ year: 2026, months: twelve(2026), netWorth: { start: 1, end: 2 } });
      for (const line of r.narrative) {
        // The year is a label, not an amount, so strip it before looking for figures.
        const withoutYear = line.replace(/\b20\d{2}\b/g, '');
        expect(withoutYear, line).to.not.match(/\d{4,}/);
      }
    });

    it('uses no em dash', () => {
      const r = buildYearRecap({ year: 2026, months: twelve(2026) });
      expect(r.narrative.join(' ')).to.not.contain('\u2014');
    });
  });

  describe('monthLabel', () => {
    it('names the month', () => {
      expect(monthLabel('2026-01')).to.equal('January');
      expect(monthLabel('2026-12')).to.equal('December');
    });
  });
});
