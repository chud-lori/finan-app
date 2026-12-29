import { describe, expect, it } from 'vitest';
import { readBack, readEntryLine } from './entryLine';

const NOW = new Date(2026, 4, 14, 15, 30); // a Thursday
const read = (line, currency = 'USD') => readEntryLine(line, { currency, now: NOW });
const day = (line, currency) => {
  const { date } = read(line, currency);
  return date && [date.getFullYear(), date.getMonth() + 1, date.getDate()].join('-');
};

describe('readEntryLine', () => {
  it('reads a whole line in English and Indonesian', () => {
    expect(read('lunch 12 yesterday')).toEqual({
      type: 'expense', description: 'lunch', amount: 12, date: new Date(2026, 4, 13, 15, 30), problem: null, dateUnread: false, timeRead: false,
    });
    expect(read('makan siang 25rb kemarin', 'IDR')).toMatchObject({ description: 'makan siang', amount: 25000, date: new Date(2026, 4, 13, 15, 30) });
  });

  it.each([
    ['lunch 12', 12], ['lunch 12.50', 12.5], ['lunch 12,50', 12.5], ['rent 1,200', 1200], ['rent 1.200', 1200], ['rent 1,200.50', 1200.5],
    ['lunch $12', 12], ['lunch $ 12.50', 12.5], ['12.50 lunch', 12.5], ['1,200 rent', 1200], ['bike 1.5k', 1500], ['lunch 12 usd', 12], ['lunch 12 dollars', 12],
    ['spent 12 on lunch', 12], ['lunch 12, yesterday', 12], ['lunch for $12', 12], ['iphone 15 $999', 999], ['vitamin b12 9', 9], ['dinner at 19:30 50', 50],
    ['iphone 15', 15], ['900 rent', 900], ['12 lunch', 12], ['45 gas yesterday', 45], ['lunch 12 with sam', 12], ['gym 30 monthly', 30], ['spent 40 at target', 40],
    ['rent 2000', 2000], ['2 coffees $8', 8], ['tax 2025 $300', 300],
  ])('USD: %s', (line, amount) => {
    expect(read(line)).toMatchObject({ amount, problem: null });
  });

  it.each([
    ['makan 25rb', 25000], ['makan 25 ribu', 25000], ['makan 25k', 25000], ['hp 1.5jt', 1500000], ['hp 1,5 juta', 1500000], ['makan Rp25.000', 25000],
    ['makan rp. 25.000,-', 25000], ['makan 25.000', 25000], ['makan 25,000', 25000], ['makan 25000', 25000], ['makan 25 ribu rupiah', 25000],
    ['25000 makan siang', 25000], ['makan 25.000,00', 25000], ['2 kopi 25000 di kantor', 25000], ['kopi 2 gelas 30rb', 30000], ['motor 12000000', 12000000],
    ['pulsa 081234567890 50000', 50000], ['parkir 2000', 2000], ['tahu 2000', 2000], ['pajak 2025 300000', 300000], ['pajak 2025 300rb', 300000],
    ['nasi goreng 2 porsi 50rb', 50000],
  ])('IDR: %s', (line, amount) => {
    expect(read(line, 'IDR')).toMatchObject({ amount, problem: null });
  });

  it.each([
    '999 iphone 15', 'iphone 15 999', '2 coffees 8', '10 eggs 3.20', '10 eggs 3', '4k tv 499', '2 x 8 socks', '2 coffees @4', 'shoes 40k or 50k',
    'cable 1.2.3', 'pulsa 081234567890', 'car 25 000', 'lunch 10-12', 'lunch 0', 'tax 2025 300', '3 for 10 socks',
    'lunch at 12', 'dinner for 4', 'bus to 5', 'shoes size 42', 'kamar no 5', 'transfer rek 123456', 'makan jam 7', 'kado buat 3',
    'calendar 2027', 'tax 2020', 'gaji mei 2020', 'transfer 1234567', 'lunch $12 tip 5', 'tip 5 lunch $12',
  ])('leaves an unclear amount empty and its number in the description: %s', (line) => {
    expect(read(line)).toMatchObject({ amount: null, problem: 'unclear', description: line });
  });

  it('does not guess thousands or cents in rupiah, or read an account number as money', () => {
    for (const line of ['makan 25', 'makan 999', 'makan 12.50', 'indomie 3 bungkus', 'hp 1.500 juta', '3 x 5000', '1 juta 500 ribu', 'transfer 123456789', 'pajak 2020', 'parkir 2026', 'kos 1jt bayar 500000', 'bayar 500000 kos 1jt', 'kopi 25000 roti 15']) {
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
    ['makan 12 2 minggu lalu', '2026-4-30'], ['lunch 12 monday', '2026-5-11'], ['makan 12 senen', '2026-5-11'], ['lunch 12 last sat', '2026-5-9'],
    ['lunch on friday 12', '2026-5-8'], ['lunch 12 thursday', '2026-5-7'], ['makan sabtu kemarin 12', '2026-5-9'], ['makan 12 hari minggu', '2026-5-10'],
    ['lunch 12 12 dec', '2025-12-12'], ['lunch 12 on 1 may', '2026-5-1'], ['makan 12 tgl 3 mei', '2026-5-3'], ['makan 12 tgl 5', '2026-5-5'],
    ['makan 12 lusa kemarin', '2026-5-12'], ['makan 12 tadi malem', '2026-5-13'], ['makan 12 semalem', '2026-5-13'], ['makan 12 semalam', '2026-5-13'],
    ['makan 12 kmrin', '2026-5-13'], ['lunch 12 1 aug', '2025-8-1'], ['lunch 12 12/12', '2025-12-12'], ['lunch 12 3/5', '2026-5-3'],
    ['lunch 12 03/05/26', '2026-5-3'], ['lunch 12 2026-05-03', '2026-5-3'], ['lunch 12 12 dec 2024', '2024-12-12'], ['lunch 12 5th may', '2026-5-5'],
    ['lunch may 3 12', '2026-5-3'], ['may 3 lunch 12', '2026-5-3'],
  ])('dates: %s', (line, date) => {
    expect(day(line)).toBe(date);
    expect(read(line)).toMatchObject({ amount: 12, dateUnread: false });
    expect(read(line).description).toMatch(/^(lunch|makan|dinner)$/);
  });

  it('reads a year after the date', () => {
    for (const line of ['lunch 28 dec, 2025', 'lunch dec 28 2025', 'lunch dec 28, 2025', 'lunch 28 dec 2025']) {
      expect(day(line)).toBe('2025-12-28');
      expect(read(line)).toMatchObject({ description: 'lunch', amount: null, problem: 'missing' });
    }
    expect(read('parkir 12 des 2000', 'IDR')).toMatchObject({ amount: null, date: new Date(2000, 11, 12, 15, 30) });
  });

  it('fills neither amount nor date when a month stands between two numbers', () => {
    for (const line of ['lunch 12 dec 28', 'lunch 12 dec 28 2025', 'lunch 12 dec 28, 2025', 'lunch 28 dec 12']) {
      expect(read(line)).toMatchObject({ description: line, amount: null, problem: 'unclear', date: null, dateUnread: true });
    }
    expect(read('lunch $12 dec 28')).toMatchObject({ amount: 12, date: new Date(2025, 11, 28, 15, 30) });
    expect(read('makan 12 des 28rb', 'IDR')).toMatchObject({ amount: 28000, date: new Date(2025, 11, 12, 15, 30) });
  });

  it('never uses a date in the future or one that does not exist', () => {
    for (const line of ['rent 900 tomorrow', 'sewa 900 besok', 'sewa 900 lusa', 'rent 900 next monday', 'rent 900 1/6/2026', 'rent 900 12/25', 'rent 900 31 apr 2026']) {
      expect(read(line)).toMatchObject({ amount: 900, date: null, dateUnread: true });
    }
  });

  it('asks about a date that is about to come instead of going back', () => {
    const at = (line, now) => readEntryLine(line, { currency: 'USD', now });
    const yearEnd = new Date(2026, 11, 29, 9);
    for (const line of ['gift 9 31 dec', 'gift 9 tgl 31', 'gift 9 tgl 30', 'gift 9 1/1', 'gift 9 5 jan']) expect(at(line, yearEnd), line).toMatchObject({ amount: 9, date: null, dateUnread: true });
    expect(at('gift 9 29 dec', yearEnd).date).toEqual(yearEnd);
    expect(at('gift 9 25 dec', yearEnd).date).toEqual(new Date(2026, 11, 25, 9));
    expect(at('gift 9 20 feb', yearEnd).date).toEqual(new Date(2026, 1, 20, 9));
    expect(at('gift 9 tgl 30', new Date(2026, 4, 1, 9)).date).toEqual(new Date(2026, 3, 30, 9));
  });

  it.each([
    'ruby tuesday 40', 'good friday 5', 'sunday times 3', 'lunch with may 20', 'black friday shoes 50', 'friday lunch 12',
    'belanja minggu ini 50', 'belanja minggu lalu 50', 'belanja minggu kemarin 50', 'malam minggu 50', 'a week ago lunch 50', 'rent last month 900',
    'sun cream 50', 'sat lunch 12', 'lunch fri 12', 'last weekend lunch 50',
  ])('asks about words that may be a date: %s', (line) => {
    expect(read(line)).toMatchObject({ amount: Number(/\d+/.exec(line)[0]), date: null, dateUnread: true, description: line.replace(/ \d+$/, '') });
  });

  it.each([
    ['belanja sabun, sampo, dll malam ini 20:17 sebesar 99500', 'belanja sabun, sampo, dll', [14, 20, 17]], ['makan 20:17 25rb', 'makan', [14, 20, 17]],
    ['makan jam 8 malam 25rb', 'makan', [14, 20, 0]], ['makan tadi malam jam 8 25rb', 'makan', [13, 20, 0]], ['makan semalam pukul 19.30 25rb', 'makan', [13, 19, 30]],
    ['kopi jam 7 pagi ini 25rb', 'kopi', [14, 7, 0]], ['kopi kemarin jam 3 sore 25rb', 'kopi', [13, 15, 0]], ['makan jam 12 siang 25rb', 'makan', [14, 12, 0]],
    ['makan jam 1 siang 25rb', 'makan', [14, 13, 0]], ['makan pkl 14 25rb', 'makan', [14, 14, 0]], ['lunch at 12:30 25k', 'lunch', [14, 12, 30]],
    ['dinner 25k yesterday 7pm', 'dinner', [13, 19, 0]], ['dinner 25k last night 8:15', 'dinner', [13, 20, 15]], ['dinner 25k 7:30 p.m. 3 may', 'dinner', [3, 19, 30]],
    ['snack 25k 12 am', 'snack', [14, 0, 0]],
  ])('reads the time in %s', (line, description, [date, hour, minute]) => {
    expect(readEntryLine(line, { currency: 'IDR', now: new Date(2026, 4, 14, 22, 46) }))
      .toMatchObject({ description, date: new Date(2026, 4, date, hour, minute), timeRead: true, dateUnread: false, problem: null });
  });

  it('asks about a time that is still to come or can be on two days', () => {
    for (const line of ['dinner at 19:30 50', 'dinner 50 today 19:30', 'dinner 50 tonight 8pm', 'snack 50 last night 1am', 'snack 50 jam 1 malam', 'snack 50 jam 12 malam', 'lunch 50 at 9:00 tomorrow']) {
      expect(read(line), line).toMatchObject({ amount: 50, date: null, dateUnread: true, timeRead: false });
    }
  });

  it('leaves two times, half a time and an impossible one in the description', () => {
    for (const line of ['court 10:00 to 12:00 $50', 'makan jam 7 $50', 'code 25:10 $50', 'code 10:75 $50']) {
      expect(read(line), line).toMatchObject({ amount: 50, description: line.replace(' $50', ''), date: null, dateUnread: false, timeRead: false });
    }
    expect(read('lunch 7 pm')).toMatchObject({ amount: null, problem: 'missing', description: 'lunch' });
  });

  it('asks about a day without a month', () => {
    for (const line of ['lunch 12 the 28th', 'lunch 12 5th', 'the 5th lunch 12']) expect(read(line)).toMatchObject({ amount: 12, date: null, dateUnread: true });
  });

  it.each(['24/7 gym 50', '1/2 chicken 8', '50/50 pizza 9'])('says nothing about a date in %s', (line) => {
    expect(read(line)).toMatchObject({ problem: null, date: null, dateUnread: false });
  });

  it('reads income only when the line is plainly about receiving', () => {
    for (const line of ['gaji 5jt', 'salary 3000', 'pemasukan 1jt', 'bonus 200rb', 'refund from the shop 20rb', 'gaji dari kantor 5jt', '+50000 dari ibu', 'honor 1jt', 'payday 3000', 'reimburse 50rb', 'bunga tabungan 20rb', 'paycheck 3000', 'gajiku 5jt']) {
      expect(read(line, 'IDR').type, line).toBe('income');
    }
    for (const line of ['lunch 12', 'grab 20', 'fromage 4']) expect(read(line).type, line).toBe('expense');
  });

  it.each([
    'potongan gaji 100rb', 'pajak bonus 100rb', 'beli kado bonus 100rb', 'thr buat ibu 100rb', 'terima paket cod 100rb', 'income tax 300rb', 'freelance designer 200rb',
    'refund fee 20rb', 'wages for cleaner 200rb', 'gaji pembantu 1jt', 'transfer masuk 200rb', 'transfer dari budi 50rb', 'dapat uang 50rb', 'jual motor 5jt',
    'got 50rb from sam', 'sold bike 200rb', 'received 50rb from sam', '+1 tamu makan 50rb', '50rb dari ibu', 'coffee from the corner 40rb',
    'dapet 50rb', 'tf 50rb', 'dibayar budi 50rb', 'kiriman ibu 50rb', 'dikasih budi 50rb',
  ])('does not decide the type of %s', (line) => {
    expect(read(line, 'IDR').type).toBeNull();
  });

  it('copes with nothing but an amount, and with long text', () => {
    expect(read('12')).toMatchObject({ description: '', amount: 12 });
    const started = Date.now();
    for (const text of ['1 '.repeat(100), '1.'.repeat(100), 'a 1,'.repeat(50), ' '.repeat(200), 'dec 1 '.repeat(33)]) read(text);
    expect(Date.now() - started).toBeLessThan(500);
  });
});

describe('readBack', () => {
  const form = { type: 'expense', amount: '$12', date: new Date(2026, 11, 29) };

  it('says the type, amount and full date', () => {
    expect(readBack(form)).toBe('Money out, $12, Tue 29 Dec 2026. Check it, then add it.');
    expect(readBack({ ...form, type: 'income' })).toBe('Money in, $12, Tue 29 Dec 2026. Check it, then add it.');
  });

  it('says the time when the line had one', () => {
    expect(readBack({ ...form, date: new Date(2026, 11, 29, 20, 17), timeRead: true })).toBe('Money out, $12, Tue 29 Dec 2026, 20:17. Check it, then add it.');
  });

  it('starts with an unclear type and ends with what else to fill', () => {
    expect(readBack({ ...form, typeUnread: true })).toBe('Not clear if money in or out (set to out), $12, Tue 29 Dec 2026. Check it, then add it.');
    expect(readBack({ ...form, amount: null, problem: 'unclear', dateUnread: true })).toBe('Money out, Tue 29 Dec 2026. Amount not clear, type it below. Date not clear, choose it below.');
    expect(readBack({ ...form, amount: null, problem: 'missing' })).toBe('Money out, Tue 29 Dec 2026. No amount found, type it below.');
    expect(readBack({ ...form, amount: null, problem: 'currency', currency: 'USD' })).toBe('Money out, Tue 29 Dec 2026. Type the amount in USD below.');
    expect(readBack({ ...form, amount: null })).toBe('Money out, Tue 29 Dec 2026. No amount yet, type it below.');
  });

  it('says what it kept', () => {
    expect(readBack({ ...form, category: 'Snack' })).toContain('Kept your category: Snack.');
    expect(readBack({ ...form, kept: ['amount', 'date'], category: 'Snack' })).toBe('Money out, $12, Tue 29 Dec 2026. Kept your amount, date. Kept your category: Snack. Check it, then add it.');
  });
});
