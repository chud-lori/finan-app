import { describe, expect, it } from 'vitest';
import { categoryInText, readEntryLine } from './entryLine';

const NOW = new Date(2026, 4, 14, 15, 30); // a Thursday
const read = (line, currency = 'USD') => readEntryLine(line, { currency, now: NOW });
const day = (line, currency) => {
  const { date } = read(line, currency);
  return date && [date.getFullYear(), date.getMonth() + 1, date.getDate()].join('-');
};

describe('readEntryLine', () => {
  it('reads a whole line in English and Indonesian', () => {
    expect(read('lunch 12 yesterday')).toEqual({
      income: false, description: 'lunch', amount: 12, date: new Date(2026, 4, 13, 15, 30), problem: null, dateUnread: false,
    });
    expect(read('makan siang 25rb kemarin', 'IDR')).toMatchObject({ description: 'makan siang', amount: 25000, date: new Date(2026, 4, 13, 15, 30) });
  });

  it.each([
    ['lunch 12', 12], ['lunch 12.50', 12.5], ['lunch 12,50', 12.5], ['rent 1,200', 1200], ['rent 1.200', 1200], ['rent 1,200.50', 1200.5],
    ['lunch $12', 12], ['lunch $ 12.50', 12.5], ['12.50 lunch', 12.5], ['900 rent', 900], ['bike 1.5k', 1500], ['lunch 12 usd', 12], ['lunch 12 dollars', 12],
    ['spent 12 on lunch', 12], ['lunch 12, yesterday', 12], ['lunch for 12', 12],
  ])('USD: %s', (line, amount) => {
    expect(read(line)).toMatchObject({ amount, problem: null });
  });

  it.each([
    ['makan 25rb', 25000], ['makan 25 ribu', 25000], ['makan 25k', 25000], ['hp 1.5jt', 1500000], ['hp 1,5 juta', 1500000], ['makan Rp25.000', 25000],
    ['makan rp. 25.000,-', 25000], ['makan 25.000', 25000], ['makan 25,000', 25000], ['makan 25000', 25000], ['makan 25 ribu rupiah', 25000],
    ['25000 makan siang', 25000], ['makan 25.000,00', 25000], ['2 kopi 25000 di kantor', 25000], ['kopi 2 gelas 30rb', 30000],
  ])('IDR: %s', (line, amount) => {
    expect(read(line, 'IDR')).toMatchObject({ amount, problem: null });
  });

  it.each([
    ['iphone 15 999', 'iphone 15', 999], ['2 coffees 8', '2 coffees', 8], ['10 eggs 3.20', '10 eggs', 3.2], ['2 coffees 8 12 dec', '2 coffees', 8],
    ['vitamin b12 9', 'vitamin b12', 9], ['1/2 chicken 8', '1/2 chicken', 8], ['50/50 pizza 9', '50/50 pizza', 9], ['spent 12 on lunch', 'lunch', 12],
  ])('keeps numbers of the item: %s', (line, description, amount) => {
    expect(read(line)).toMatchObject({ description, amount, problem: null });
  });

  it.each([
    '999 iphone 15', '2 coffees', '10 eggs 3', '4k tv 499', '2 x 8 socks', '2 coffees @4', 'shoes 40k or 50k', 'cable 1.2.3', 'pulsa 081234567890',
    'car 25 000', 'lunch 10-12', 'lunch 0',
  ])('leaves an unclear amount empty: %s', (line) => {
    expect(read(line)).toMatchObject({ amount: null, problem: 'unclear' });
  });

  it('does not guess thousands or cents in rupiah', () => {
    for (const line of ['makan 25', 'makan 12.50', 'indomie 3 bungkus', 'hp 1.500 juta', '3 x 5000', '1 juta 500 ribu']) {
      expect(read(line, 'IDR')).toMatchObject({ amount: null, problem: 'unclear' });
    }
  });

  it('tells a missing amount from another currency', () => {
    expect(read('lunch yesterday')).toMatchObject({ description: 'lunch', amount: null, problem: 'missing' });
    expect(read('lunch $12', 'IDR')).toMatchObject({ amount: null, problem: 'currency' });
    expect(read('makan rp25.000', 'USD')).toMatchObject({ amount: null, problem: 'currency' });
    expect(read('lunch s$12', 'SGD').amount).toBe(12);
  });

  it.each([
    ['lunch 12 today', '2026-5-14'], ['makan 12 hari ini', '2026-5-14'], ['makan tadi siang 12', '2026-5-14'], ['kemarin makan 12', '2026-5-13'],
    ['dinner 12 last night', '2026-5-13'], ['kemarin lusa makan 12', '2026-5-12'], ['lunch 12 3 days ago', '2026-5-11'], ['makan 12 2 hari yang lalu', '2026-5-12'],
    ['lunch 12 monday', '2026-5-11'], ['lunch friday 12', '2026-5-8'], ['friday lunch 12', '2026-5-8'], ['lunch 12 last sat', '2026-5-9'],
    ['lunch 12 thursday', '2026-5-7'], ['makan jumat 12', '2026-5-8'], ['makan sabtu kemarin 12', '2026-5-9'], ['makan 12 hari minggu', '2026-5-10'],
    ['lunch 12 12 dec', '2025-12-12'], ['lunch 12 dec 12', '2025-12-12'], ['lunch 12 on 1 may', '2026-5-1'], ['makan 12 tgl 3 mei', '2026-5-3'],
    ['lunch 12 12/12', '2025-12-12'], ['lunch 12 3/5', '2026-5-3'], ['lunch 12 03/05/26', '2026-5-3'], ['lunch 12 2026-05-03', '2026-5-3'],
    ['lunch 12 12 dec 2024', '2024-12-12'], ['lunch 12 5th may', '2026-5-5'],
  ])('dates: %s', (line, date) => {
    expect(day(line)).toBe(date);
    expect(read(line)).toMatchObject({ amount: 12, dateUnread: false });
    expect(read(line).description).toMatch(/^(lunch|makan|dinner)$/);
  });

  it('never uses a date in the future or one that does not exist', () => {
    for (const line of ['rent 900 tomorrow', 'sewa 900 besok', 'rent 900 next monday', 'rent 900 1/6/2026', 'rent 900 12/25', 'rent 900 31 apr 2026']) {
      expect(read(line)).toMatchObject({ amount: 900, date: null, dateUnread: true });
    }
  });

  it.each([
    ['black friday shoes 50', 'black friday shoes'], ['parkir pasar minggu 50', 'parkir pasar minggu'], ['belanja minggu ini 50', 'belanja minggu ini'],
    ['malam minggu 50', 'malam minggu'], ['sun cream 50', 'sun cream'], ['24/7 gym 50', '24/7 gym'], ['dinner at 19:30 50', 'dinner at 19:30'],
  ])('leaves words that only look like a date: %s', (line, description) => {
    expect(read(line)).toMatchObject({ description, amount: 50, date: null, dateUnread: false });
  });

  it('takes a number after a date as money unless it is a recent year', () => {
    expect(read('parkir 12 des 2000', 'IDR')).toMatchObject({ description: 'parkir', amount: 2000 });
    expect(day('parkir 12 des 2000', 'IDR')).toBe('2025-12-12');
    expect(read('parkir 12 des 2025', 'IDR')).toMatchObject({ amount: null, problem: 'missing' });
  });

  it('knows income from its words', () => {
    for (const line of ['gaji 5jt', 'salary 3000', 'received 50 from sam', 'bonus 200', 'terima 50 dari sam']) expect(read(line).income).toBe(true);
    for (const line of ['lunch 12', 'gaji pembantu 1jt', 'bayar gaji 1jt', 'terima kasih card 5']) expect(read(line).income).toBe(false);
    expect(read('received 50 from sam')).toMatchObject({ description: 'received from sam', amount: 50 });
  });

  it('copes with nothing but an amount, and with long text', () => {
    expect(read('12')).toMatchObject({ description: '', amount: 12 });
    const started = Date.now();
    for (const text of ['1 '.repeat(100), '1.'.repeat(100), 'a 1,'.repeat(50), ' '.repeat(200)]) read(text);
    expect(Date.now() - started).toBeLessThan(500);
  });
});

describe('categoryInText', () => {
  it('finds whole words only, and the longest name first', () => {
    expect(categoryInText('Pet food for the cat', ['food', 'pet food', 'at'])).toBe('pet food');
    expect(categoryInText('seafood', ['food', '***'])).toBeUndefined();
  });
});
