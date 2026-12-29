import { describe, it, expect } from 'vitest';
import { csvPreview, csvDecode, hasKnownColumns } from './csvPreview';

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

describe('csvDecode', () => {
  it('is UTF-8 unless more letters are broken than whole, like the import', () => {
    // The same bytes are in test/csvBankFiles.integration.test.js of the backend.
    for (const [raw, text] of /** @type {[number[], string][]} */ ([
      [[0x43, 0xc3, 0xa9, 0xc3, 0xa8, 0x96], 'C\u00e9\u00e8\ufffd'],
      [[0x43, 0xe9, 0x96], 'C\u00e9\u2013'],
      [[0x43, 0xc3, 0xa9, 0xe9, 0x2c, 0xe9], 'C\u00c3\u00a9\u00e9,\u00e9'],
    ])) expect(csvDecode(new Uint8Array(raw))).toBe(text);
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
