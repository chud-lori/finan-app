import { describe, it, expect } from 'vitest';
import { formatCount, formatCurrency } from './format';
import { buildYearRecapSlides, describeCoverage } from './yearRecapSlides';
import { withTile, yearRecap } from './yearRecapFixture';

const options = {
  formatAmount: (v) => formatCurrency(v, 'USD'),
  formatCount: (v) => formatCount(v, 'USD'),
};
const build = (recap = yearRecap(), over = {}) => buildYearRecapSlides(recap, { ...options, ...over });
const ids = (slides) => slides.map(s => s.id);
const find = (slides, id) => slides.find(s => s.id === id);
const words = (slide) => [slide.title, ...slide.text].join(' ');

describe('buildYearRecapSlides', () => {
  it('tells the full year in order', () => {
    expect(ids(build())).toEqual([
      'title', 'money', 'lastYear', 'categories', 'months', 'climb', 'netWorth', 'transactions', 'summary',
    ]);
  });

  it('gives every slide a text alternative', () => {
    for (const slide of build()) expect(slide.text.length, slide.id).to.be.greaterThan(0);
  });

  it('has nothing to play when the year is unavailable', () => {
    expect(build(yearRecap({ available: false }))).toEqual([]);
    expect(build(null)).toEqual([]);
  });
});

describe('title', () => {
  it('says "so far" only while the year is running', () => {
    expect(build()[0].title).to.equal('Your 2026 so\u00a0far');
    expect(build(yearRecap({ inProgress: false }))[0].title).to.equal('Your 2026');
    expect(build()[0].text).toEqual(['Covers 11 of 12 months: January to November.']);
  });

  it('keeps a gap in the covered months visible', () => {
    expect(describeCoverage(['2026-01', '2026-02', '2026-03', '2026-05', '2026-07', '2026-08']))
      .to.equal('January to March, May, July to August');
  });
});

describe('earned and spent', () => {
  it('puts the amounts first and the rate second', () => {
    expect(words(find(build(), 'money'))).to.equal(
      'You earned $64,000 and spent $48,250. That left $15,750. You kept 25% of what you earned.',
    );
  });

  it('words a shortfall as one, with no rate', () => {
    let recap = withTile(yearRecap(), 'income', { value: 40000 });
    recap = withTile(recap, 'savingsRate', { value: -21 });
    const slide = find(build(recap), 'money');
    expect(words(slide)).to.equal('You earned $40,000 and spent $48,250. You spent $8,250 more than you earned.');
    expect(slide.hero.tone).to.equal('negative');
  });

  it('has no rate line without income', () => {
    const recap = withTile(withTile(yearRecap(), 'income', { value: 0 }), 'savingsRate', null);
    expect(words(find(build(recap), 'money'))).to.equal('You spent $48,250. No income was logged.');
  });
});

describe('against last year', () => {
  it('states both amounts, then the difference, then the percentage', () => {
    const slide = find(build(), 'lastYear');
    expect(slide.title).to.equal('Your spending against the same months of 2025');
    expect(slide.text).toEqual(['2025: $53,450. 2026: $48,250.', 'You spent $5,200 less, 10% lower.']);
  });

  it('shows two amounts and no verdict when the change is immaterial', () => {
    const slide = find(build(withTile(yearRecap(), 'expense', { baseline: 48000 })), 'lastYear');
    expect(slide.text).toEqual(['2025: $48,000. 2026: $48,250.']);
    expect(slide.hero).to.equal(undefined);
    expect(slide.notes).to.equal(undefined);
  });

  it('withholds the percentage on an immaterial base', () => {
    const slide = find(build(withTile(yearRecap(), 'expense', { baseline: 200 })), 'lastYear');
    expect(slide.text[1]).to.equal('You spent $48,050 more.');
    expect(slide.notes).toEqual([]);
  });

  it('is dropped without a baseline', () => {
    expect(ids(build(withTile(yearRecap(), 'expense', { baseline: null })))).not.to.include('lastYear');
  });
});

describe('categories and months', () => {
  it('leads with money and follows with the share', () => {
    expect(find(build(), 'categories').text[0]).to.equal('Groceries: $12,400, 26% of what you spent.');
  });

  it('names the heaviest and lightest months', () => {
    expect(find(build(), 'months').text).toEqual([
      'Most spent: October, at $6,100.', 'Least spent: April, at $3,150.', 'Not included: December.',
    ]);
  });

  it('gives an uncovered month no bar and a covered month with no spending a zero one', () => {
    const recap = yearRecap();
    recap.months[1].expense = 0;
    const { rows } = find(build(recap), 'months');
    expect(rows).to.have.length(12);
    expect(rows[1].width).to.equal(0);
    expect(rows[11].width).to.equal(undefined);
  });

  it('counts a covered month with no spending as the lightest', () => {
    const recap = yearRecap();
    recap.months[1].expense = 0;
    expect(find(build(recap), 'months').text).toContain('Least spent: February, at $0.');
  });

  it('names no winner when the top two categories tie', () => {
    const recap = yearRecap();
    recap.topCategories[1].total = recap.topCategories[0].total;
    expect(find(build(recap), 'categories').title).to.equal('Where your money went');
  });

  it('drops the month slide when no month stands out', () => {
    const recap = yearRecap();
    recap.months.forEach(m => { m.expense = 100; });
    expect(ids(build(recap))).not.to.include('months');
  });
});

describe('biggest climb', () => {
  it('states from, to and the change', () => {
    expect(find(build(), 'climb').text).toEqual([
      'From $4,200 to $6,900.', 'That is $2,700 more than in the same months of 2025, 64% higher.',
    ]);
  });

  it('shows no percentage when one purchase carried it', () => {
    const slide = find(build(withTile(yearRecap(), 'topMover', { count: 1 })), 'climb');
    expect(words(slide)).to.contain('on a single purchase');
    expect(JSON.stringify(slide)).not.to.contain('%');
  });
});

describe('net worth', () => {
  it('reads "held steady" with no difference when the change is immaterial', () => {
    const slide = find(build(withTile(yearRecap(), 'netWorth', { baseline: 96000 })), 'netWorth');
    expect(slide.title).to.equal('Your net worth held steady');
    expect(slide.text).toEqual(['Start: $96,000. End: $96,400.']);
    expect(slide.hero).to.equal(undefined);
  });

  it('draws no bars for a net worth below zero', () => {
    const slide = find(build(withTile(yearRecap(), 'netWorth', { baseline: -5000 })), 'netWorth');
    expect(slide.rows.every(r => r.width === undefined)).to.equal(true);
    expect(slide.text[0]).to.equal('Start: -$5,000. End: $96,400.');
  });

  it('is dropped when either reading is missing', () => {
    expect(ids(build(withTile(yearRecap(), 'netWorth', { baseline: null })))).not.to.include('netWorth');
    expect(ids(build(withTile(yearRecap(), 'netWorth', null)))).not.to.include('netWorth');
  });
});

describe('summary', () => {
  it('repeats the opening, the money and the top category', () => {
    expect(words(find(build(), 'summary'))).to.equal(
      'Your 2026 so\u00a0far Covers 11 of 12 months: January to November. You earned $64,000 and spent $48,250. '
      + 'That left $15,750. You kept 25% of what you earned. Groceries took the biggest share.',
    );
  });
});

describe('hideAmounts', () => {
  const hidden = build(yearRecap(), { hideAmounts: true });

  it('drops the slides that are only amounts', () => {
    expect(ids(hidden)).toEqual(['title', 'money', 'categories', 'months', 'transactions', 'summary']);
  });

  it('leaves no amount anywhere in the model', () => {
    const shortfall = withTile(yearRecap(), 'income', { value: 40000 });
    const noIncome = withTile(yearRecap(), 'income', { value: 0 });
    for (const recap of [yearRecap(), shortfall, noIncome]) {
      const formatted = JSON.stringify(build(recap, { hideAmounts: true }));
      expect(formatted).not.to.match(/\$|64,?000|40,?000|48,?250|12,?400|6,?100/);
    }
  });

  it('keeps the rate, the shares and the bars', () => {
    expect(find(hidden, 'money').title).to.equal('You kept 25% of what you earned.');
    expect(find(hidden, 'categories').text[0]).to.equal('Groceries: 26% of what you spent.');
    expect(find(hidden, 'categories').rows[0]).toEqual({ label: 'Groceries', detail: '26%', width: 1 });
    expect(find(hidden, 'months').rows[9].width).to.equal(1);
  });
});
