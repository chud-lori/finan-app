import { describe, it, expect } from 'vitest';
import { cadenceLabel } from './format';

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
