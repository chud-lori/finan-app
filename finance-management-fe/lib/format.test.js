import { describe, it, expect } from 'vitest';
import { amountInputMode, amountToInput, billCadenceLabel, cadenceLabel, formatAmountInput, formatCurrency, parseAmountInput } from './format';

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

  it('reads a pasted amount the way it was written, whatever the format', () => {
    for (const [currency, format] of [['USD', 'dot'], ['USD', 'comma'], ['EUR', 'dot'], ['EUR', 'comma']]) {
      for (const pasted of ['1,234.56', '1.234,56', '1234.56', '1234,56', ' $1,234.56 ', 'Rp. 1.234,56']) {
        expect(parseAmountInput(formatAmountInput(pasted, currency, format), currency, format), `${pasted} in ${currency} ${format}`).to.equal(1234.56);
      }
      expect(parseAmountInput(formatAmountInput('1.234.567,8', currency, format), currency, format)).to.equal(1234567.8);
    }
  });

  it('drops pasted cents where the currency has none', () => {
    for (const currency of ['IDR', 'JPY']) {
      expect(parseAmountInput(formatAmountInput('1.500.000,00', currency), currency)).to.equal(1500000);
      expect(parseAmountInput(formatAmountInput('1,234.56', currency), currency)).to.equal(1234);
      expect(parseAmountInput(formatAmountInput('1.500.000', currency), currency)).to.equal(1500000);
      expect(parseAmountInput(formatAmountInput('1,500,000', currency), currency)).to.equal(1500000);
    }
  });

  it('asks for a keypad with a separator only where there are cents', () => {
    expect(amountInputMode('USD')).to.equal('decimal');
    expect(amountInputMode('IDR')).to.equal('numeric');
  });
});
