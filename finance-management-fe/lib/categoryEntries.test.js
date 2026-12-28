import { describe, it, expect } from 'vitest';
import { groupEntries } from './categoryEntries';

const entry = (description, amount) => ({ description, amount, category: 'food' });

describe('groupEntries', () => {
  const entries = [entry('Pizza', 20), entry('Iced latte', 9.1), entry('iced latte ', 9.2), entry('Iced latte', 9.3), entry('', 5)];

  it('puts equal descriptions in one row, highest total first', () => {
    expect(groupEntries(entries, true)).toEqual([
      { text: 'Iced latte', count: 3, total: 27.6 },
      { text: 'Pizza', count: 1, total: 20 },
      { text: 'Food', count: 1, total: 5 },
    ]);
  });

  it('adds nothing up when entries are missing', () => {
    const rows = groupEntries(entries, false);
    expect(rows).toHaveLength(5);
    expect(rows.every(r => r.count === 1)).toBe(true);
  });
});
