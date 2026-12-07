import { describe, it, expect } from 'vitest';
import { cadenceLabel, billCadenceLabel } from './format';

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
