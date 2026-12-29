import { describe, it, expect } from 'vitest';
import { csvPreview, csvStart, hasKnownColumns } from './csvPreview';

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

describe('csvStart', () => {
  it('reads UTF-8, also when the cut falls inside a letter, and Windows-1252 otherwise', () => {
    const utf8 = new TextEncoder().encode('Café');
    expect(csvStart(utf8)).toBe('Café');
    expect(csvStart(utf8.slice(0, 4))).toBe('Caf');
    expect(csvStart(new Uint8Array([0x43, 0x61, 0x66, 0xe9, 0x96, 0x33]))).toBe('Café\u20133');
  });
});

describe('hasKnownColumns', () => {
  it('knows our own export, title block included', () => {
    expect(hasKnownColumns('Finan App - Transaction Export\nTotal records:,1\n\nDescription,Amount,Type,Category,Date & Time,Timezone,Currency\nTea,3,expense,food,x,UTC,USD')).toBe(true);
    expect(hasKnownColumns('title,"amount",type,category,time\r\nTea,3,expense,food,2026-01-05')).toBe(true);
  });

  it('asks for the columns when one is missing, spelled in a way the import does not read, or split by another mark', () => {
    for (const header of [
      'Description,Amount,Category,Date', 'Description,Amount,Type,Category', 'Description,Amount,Type,Category,date',
      'Description, Amount, Type, Category, Date', 'Description;Amount;Type;Category;Date', 'Tanggal,Keterangan,Debet,Kredit', '',
    ]) expect(hasKnownColumns(`${header}\na,b,c,d,e`), header).toBe(false);
  });
});
