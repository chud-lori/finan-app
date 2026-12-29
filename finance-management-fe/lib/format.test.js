import { describe, it, expect } from 'vitest';
import { amountInputMode, amountToInput, billCadenceLabel, cadenceLabel, compactAmount, dueLabel, formatAmountInput, formatCurrency, formatDate, formatDay, parseAmountInput, parsePastedAmount } from './format';

describe('format — cadenceLabel', () => {
  it('states the measured gap when one is known', () => {
    expect(cadenceLabel('biweekly', 16)).to.equal('every ~16 days');
    expect(cadenceLabel('weekly', 7)).to.equal('every ~7 days');
  });

  it('spells out the buckets that read two ways in English', () => {
    expect(cadenceLabel('biweekly')).to.equal('every 2 weeks');
    expect(cadenceLabel('bimonthly')).to.equal('every 2 months');
  });

  it('passes through a cadence that already reads unambiguously', () => {
    expect(cadenceLabel('monthly')).to.equal('monthly');
    expect(cadenceLabel('quarterly')).to.equal('quarterly');
    expect(cadenceLabel('irregular')).to.equal('irregular');
  });

  it('ignores an absent or zero interval rather than printing "every ~0 days"', () => {
    expect(cadenceLabel('biweekly', 0)).to.equal('every 2 weeks');
    expect(cadenceLabel('biweekly', undefined)).to.equal('every 2 weeks');
    expect(cadenceLabel('biweekly', null)).to.equal('every 2 weeks');
  });
});

describe('format — billCadenceLabel', () => {
  it('keeps the bucket name for a schedule the bill really holds', () => {
    expect(billCadenceLabel('monthly', 30)).to.equal('monthly');
    expect(billCadenceLabel('quarterly', 91)).to.equal('quarterly');
  });

  it('still spells out the ambiguous buckets', () => {
    expect(billCadenceLabel('biweekly', 14)).to.equal('every 2 weeks');
    expect(billCadenceLabel('bimonthly', 61)).to.equal('every 2 months');
  });

  it('falls back to measured days when the detector sent no bucket name', () => {
    expect(billCadenceLabel(null, 40)).to.equal('every ~40 days');
  });
});

describe('format: amounts with cents', () => {
  const type = (keys, ...prefs) => [...keys].reduce((text, key) => formatAmountInput(text + key, ...prefs), '');

  it('shows cents only when there are some, and never for rupiah or yen', () => {
    expect(formatCurrency(12.5, 'USD')).to.equal('$12.50');
    expect(formatCurrency(12, 'USD')).to.equal('$12');
    expect(formatCurrency(1234.5, 'JPY', 'comma')).not.to.contain('.');
    expect(formatCurrency(1234, 'IDR').replace(/\s/g, ' ')).to.equal('Rp 1.234');
  });

  it('groups while typing, in the format the user chose', () => {
    expect(type('1000', 'IDR', 'dot')).to.equal('1.000');
    expect(type('1000', 'IDR', 'comma')).to.equal('1,000');
    expect(type('12.5', 'IDR', 'dot')).to.equal('125');
  });

  it('keeps cents, two at most', () => {
    expect(type('1234.567', 'USD', 'dot')).to.equal('1,234.56');
    expect(type('.5', 'USD', 'dot')).to.equal('0.5');
    expect(type('1.2.3', 'USD', 'dot')).to.equal('1.23');
  });

  it('takes either key as the separator, whatever the phone offers', () => {
    expect(type('1234.50', 'EUR', 'dot')).to.equal('1.234,50');
    expect(type('1234,50', 'EUR', 'dot')).to.equal('1.234,50');
    expect(type('1234,50', 'USD', 'dot')).to.equal('1,234.50');
  });

  it('regroups after a deletion instead of reading the group mark as cents', () => {
    expect(formatAmountInput('1.23', 'EUR', 'dot')).to.equal('123');
    expect(formatAmountInput('1,23', 'USD', 'dot')).to.equal('123');
  });

  it('reads back the number that was typed', () => {
    for (const [currency, format] of [['USD', 'dot'], ['EUR', 'dot'], ['EUR', 'comma'], ['IDR', 'dot']]) {
      const cents = currency === 'IDR' ? '' : '.50';
      expect(parseAmountInput(type(`1234567${cents}`, currency, format), currency, format)).to.equal(Number(`1234567${cents}`));
    }
    expect(parseAmountInput('12.', 'USD', 'dot')).to.equal(12);
  });

  it('fills the field from a stored amount', () => {
    expect(amountToInput(1234.5, 'USD', 'dot')).to.equal('1,234.50');
    expect(amountToInput(1234.5, 'EUR', 'dot')).to.equal('1.234,50');
    expect(amountToInput(12, 'USD', 'dot')).to.equal('12');
    expect(amountToInput(1000.4, 'IDR', 'dot')).to.equal('1.000');
  });

  it('keeps typed cents on screen but out of the value where the currency has none', () => {
    for (const [currency, format, grouped] of [['IDR', 'dot', '1.500.000,00'], ['IDR', 'comma', '1,500,000.00'], ['JPY', 'comma', '1,500,000.00']]) {
      const typed = type(`1500000${grouped.slice(-3)}`, currency, format);
      expect(typed).to.equal(grouped);
      expect(parseAmountInput(typed, currency, format)).to.equal(1500000);
      expect(parseAmountInput(type(grouped, currency, format), currency, format)).to.equal(1500000);
      expect(type(grouped.slice(0, -3), currency, format)).to.equal(grouped.slice(0, -3));
    }
  });

  it('reads a pasted amount the way it was written', () => {
    for (const [text, amount] of [
      ['12,50', 12.5], ['999.99', 999.99], ['1,5', 1.5], ['0,05', 0.05], ['.50', 0.5], ['12', 12],
      ['1,234.56', 1234.56], ['1.234,56', 1234.56], ['1234,56', 1234.56], [' $1,234.56 ', 1234.56], ['Rp. 1.234,56', 1234.56],
      ['1.234.567', 1234567], ['1,234,567', 1234567], ['1.234.567,8', 1234567.8], ['1\u00a0234,50', 1234.5],
      ['1.500', 1500], ['1,500', 1500], ['Rp 1.500,-', 1500], ['0.125', 0.13], ['1234.567', 1234.57],
    ]) expect(parsePastedAmount(text, 'USD'), text).to.equal(amount);
    expect(parsePastedAmount('n/a', 'USD')).to.equal(null);
  });

  it('drops pasted cents where the currency has none', () => {
    for (const currency of ['IDR', 'JPY']) {
      expect(parsePastedAmount('1.500.000,00', currency)).to.equal(1500000);
      expect(parsePastedAmount('1,234.56', currency)).to.equal(1234);
      expect(parsePastedAmount('1,500,000', currency)).to.equal(1500000);
    }
  });

  it('asks for a keypad with a separator only where there are cents', () => {
    expect(amountInputMode('USD')).to.equal('decimal');
    expect(amountInputMode('IDR')).to.equal('numeric');
  });
});

describe('dates', () => {
  it('are in English with the day first, in the zone they were recorded in', () => {
    expect(formatDate('2026-05-31T18:30:00Z', 'Asia/Jakarta')).to.equal('1 Jun 2026, 01:30');
    expect(formatDate('2026-12-26T06:00:00Z', 'Asia/Jakarta')).to.equal('26 Dec 2026, 13:00');
    expect(formatDay(new Date(2026, 9, 5))).to.equal('5 Oct');
    expect(formatDay(new Date(2026, 9, 5), { year: true })).to.equal('5 Oct 2026');
  });
});

describe('dueLabel', () => {
  it('calls a bill due today until the day ends', () => {
    expect(dueLabel('2026-12-27', new Date(2026, 11, 27, 0, 5))).to.equal('due today');
    expect(dueLabel('2026-12-27', new Date(2026, 11, 27, 23, 30))).to.equal('due today');
    expect(dueLabel('2026-12-27', new Date(2026, 11, 28, 0, 5))).to.equal('overdue');
    expect(dueLabel('2026-12-28', new Date(2026, 11, 27, 23, 30))).to.equal('due tomorrow');
    expect(dueLabel('2027-01-05', new Date(2026, 11, 27))).to.equal('due in 9d');
    expect(dueLabel('2027-03-01', new Date(2026, 11, 27))).to.equal('due 1 Mar');
  });
});

describe('format: compactAmount', () => {
  it('keeps the half steps an axis uses', () => {
    expect([0, 750, 1500, 3000, 4500, 10500, 2_500_000, 3e9].map(compactAmount))
      .to.deep.equal(['0', '750', '1.5K', '3K', '4.5K', '10.5K', '2.5M', '3B']);
    expect(compactAmount(-1500)).to.equal('−1.5K');
  });
});
