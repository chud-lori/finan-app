import { describe, it, expect } from 'vitest';
import {
  budgetState, categoryRows, formatDateRange, hasBudget, isEmptyProject,
  splitProjects, validateDateRange, validateNewProject,  toPickerDate,
  toApiDate,
} from './projects';

const project = (over) => ({
  id: 'p1', name: 'Japan trip', budget: 20_000_000, startDate: '2026-11-01', endDate: '2026-11-14',
  closed: false, spend: 8_000_000, savingsOutflow: 0, txCount: 12, remaining: 12_000_000,
  byCategory: [{ category: 'flight', total: 5_000_000, count: 2 }, { category: 'food', total: 3_000_000, count: 10 }],
  ...over,
});

describe('budgetState', () => {
  it('reports what is left against the budget the user set', () => {
    const b = budgetState(project());
    expect(b.remaining).to.equal(12_000_000);
    expect(b.percentUsed).to.equal(40);
    expect(b.barWidth).to.equal(40);
    expect(b.over).to.equal(false);
    expect(b.tone).to.equal('ok');
  });

  it('withholds remaining, the percentage, the bar and the tone together when no budget is set', () => {
    expect(budgetState(project({ budget: 0, remaining: null }))).to.equal(null);
    expect(hasBudget(project({ budget: 0 }))).to.equal(false);
  });

  it('treats a missing budget the same as a zero one', () => {
    expect(budgetState(project({ budget: undefined, remaining: null }))).to.equal(null);
  });

  it('trusts the server figure for what is left, because only it knows if savings count', () => {
    const b = budgetState(project({ spend: 8_000_000, savingsOutflow: 3_000_000, remaining: 15_000_000 }));
    expect(b.remaining).to.equal(15_000_000);
  });

  it('derives what is left when the server sends no figure', () => {
    const b = budgetState(project({ remaining: null }));
    expect(b.remaining).to.equal(12_000_000);
  });

  it('turns the tone before the budget runs out, not after', () => {
    expect(budgetState(project({ spend: 16_000_000, remaining: 4_000_000 })).tone).to.equal('near');
    expect(budgetState(project({ spend: 15_000_000, remaining: 5_000_000 })).tone).to.equal('ok');
  });

  it('calls it over on a negative remainder and caps the bar at full', () => {
    const b = budgetState(project({ spend: 25_000_000, remaining: -5_000_000 }));
    expect(b.over).to.equal(true);
    expect(b.tone).to.equal('over');
    expect(b.percentUsed).to.equal(125);
    expect(b.barWidth).to.equal(100);
  });

  it('keeps a budgeted project with nothing tagged yet out of any alarming tone', () => {
    const b = budgetState(project({ spend: 0, txCount: 0, remaining: 20_000_000, byCategory: [] }));
    expect(b.tone).to.equal('ok');
    expect(b.percentUsed).to.equal(0);
  });
});

describe('isEmptyProject', () => {
  it('reads a project with no transactions as empty rather than as zero spend', () => {
    expect(isEmptyProject(project({ txCount: 0, spend: 0 }))).to.equal(true);
    expect(isEmptyProject(project({ txCount: undefined }))).to.equal(true);
    expect(isEmptyProject(project())).to.equal(false);
  });
});

describe('categoryRows', () => {
  it('orders the breakdown by money and sizes each bar against the biggest row', () => {
    const rows = categoryRows(project());
    expect(rows.map(r => r.category)).to.deep.equal(['flight', 'food']);
    expect(rows[0].barWidth).to.equal(100);
    expect(rows[1].barWidth).to.equal(60);
  });

  it('shares are of the headline spend sitting above them', () => {
    const rows = categoryRows(project());
    expect(rows[0].share).to.equal(62.5);
    expect(rows[1].share).to.equal(37.5);
  });

  it('withholds the share when there is no headline spend to be a share of', () => {
    const rows = categoryRows(project({ spend: 0 }));
    expect(rows[0].share).to.equal(null);
  });

  it('drops rows carrying no money and survives a project with no breakdown', () => {
    expect(categoryRows(project({ byCategory: [{ category: 'gift', total: 0, count: 0 }] }))).to.deep.equal([]);
    expect(categoryRows(project({ byCategory: undefined }))).to.deep.equal([]);
  });
});

describe('splitProjects', () => {
  const open1 = project({ id: 'a', startDate: '2026-11-01' });
  const open2 = project({ id: 'b', startDate: '2026-12-01' });
  const done = project({ id: 'c', startDate: '2026-01-01', closed: true });

  it('keeps closed projects rather than dropping them from the page', () => {
    const { open, closed } = splitProjects([open1, done, open2]);
    expect(open.map(p => p.id)).to.deep.equal(['b', 'a']);
    expect(closed.map(p => p.id)).to.deep.equal(['c']);
  });

  it('copes with a response that carries no list', () => {
    expect(splitProjects(undefined)).to.deep.equal({ open: [], closed: [] });
  });
});

describe('validateDateRange', () => {
  it('accepts a range, including a single day', () => {
    expect(validateDateRange({ from: '2026-11-01', to: '2026-11-14' }).valid).to.equal(true);
    expect(validateDateRange({ from: '2026-11-01', to: '2026-11-01' }).valid).to.equal(true);
  });

  it('needs both ends', () => {
    expect(validateDateRange({ from: '2026-11-01', to: '' }).reason).to.equal('Pick both a start and an end date.');
    expect(validateDateRange({ from: '', to: '2026-11-01' }).valid).to.equal(false);
  });

  it('rejects a range that runs backwards', () => {
    expect(validateDateRange({ from: '2026-11-14', to: '2026-11-01' }).reason).to.equal('The end date is before the start date.');
  });
});

describe('validateNewProject', () => {
  const form = { name: ' Japan trip ', budget: '20000000', startDate: '2026-11-01', endDate: '2026-11-14' };

  it('trims the name and passes the budget through as a number', () => {
    const v = validateNewProject(form);
    expect(v.valid).to.equal(true);
    expect(v.body).to.deep.equal({ name: 'Japan trip', budget: 20_000_000, startDate: '2026-11-01', endDate: '2026-11-14' });
  });

  it('reads a blank budget as no budget, and a blank end date as open-ended', () => {
    const v = validateNewProject({ ...form, budget: '', endDate: '' });
    expect(v.body).to.deep.equal({ name: 'Japan trip', budget: 0, startDate: '2026-11-01', endDate: null });
  });

  it('insists on a name and a start date', () => {
    expect(validateNewProject({ ...form, name: '   ' }).reason).to.equal('Give the project a name.');
    expect(validateNewProject({ ...form, startDate: '' }).reason).to.equal('Pick the date the project starts.');
  });

  it('rejects an end date before the start, and a budget that is not a positive number', () => {
    expect(validateNewProject({ ...form, endDate: '2026-10-01' }).reason).to.equal('The end date is before the start date.');
    expect(validateNewProject({ ...form, budget: '-5' }).valid).to.equal(false);
    expect(validateNewProject({ ...form, budget: 'lots' }).valid).to.equal(false);
  });
});

describe('formatDateRange', () => {
  it('reads a date-only string in UTC, so the day cannot slip west of Greenwich', () => {
    expect(formatDateRange('2026-11-01', '2026-11-14')).to.equal('1 Nov 2026 – 14 Nov 2026');
    expect(formatDateRange('2026-11-01T00:00:00.000Z', null)).to.equal('From 1 Nov 2026');
  });

  it('says nothing without a start date', () => {
    expect(formatDateRange(null, '2026-11-14')).to.equal(null);
  });
});

describe('date conversion between the API and the picker', () => {
  it('parses a bare date as local, not UTC', () => {
    const d = toPickerDate('2026-12-07');
    expect(d.getFullYear()).toBe(2026);
    expect(d.getMonth()).toBe(11);
    expect(d.getDate()).toBe(7);
  });

  it('round-trips a date string unchanged', () => {
    expect(toApiDate(toPickerDate('2026-01-31'))).toBe('2026-01-31');
    expect(toApiDate(toPickerDate('2026-12-01'))).toBe('2026-12-01');
  });

  it('pads single-digit months and days', () => {
    expect(toApiDate(new Date(2026, 0, 5))).toBe('2026-01-05');
  });

  it('treats an empty or malformed value as no date', () => {
    expect(toPickerDate('')).toBeUndefined();
    expect(toPickerDate(null)).toBeUndefined();
    expect(toPickerDate('not-a-date')).toBeUndefined();
    expect(toApiDate(null)).toBe('');
  });
});
