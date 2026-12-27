import { describe, it, expect } from 'vitest';
import { csvPreview } from './csvPreview';

describe('csvPreview', () => {
  it('skips the title block our own export writes', () => {
    const text = ['Finan App - Transaction Export', 'Period:,"All time"', 'Exported on:,2026-12-27', 'Total records:,1', '',
      'Description,Amount,Type,Category,Date & Time,Timezone,Currency', '"Lunch, two people",12.5,expense,food,12/1/2026 12:00:00,UTC,USD'].join('\n');
    expect(csvPreview(text)).toEqual({
      headers: ['Description', 'Amount', 'Type', 'Category', 'Date & Time', 'Timezone', 'Currency'],
      rows: [['Lunch, two people', '12.5', 'expense', 'food', '12/1/2026 12:00:00', 'UTC', 'USD']],
    });
  });

  it('shows the first line as the header when none is recognised', () => {
    expect(csvPreview('a,b\r\n1,2\r\n3,4\r\n5,6\r\n7,8')).toEqual({ headers: ['a', 'b'], rows: [['1', '2'], ['3', '4'], ['5', '6']] });
    expect(csvPreview('\n')).toBe(null);
  });
});
