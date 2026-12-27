import { afterEach, describe, expect, it } from 'vitest';
import { RANGE_PRESETS } from './rangePresets';

const zone = process.env.TZ;
afterEach(() => {
  if (zone === undefined) delete process.env.TZ;
  else process.env.TZ = zone;
});

const ranges = (now) => Object.fromEntries(RANGE_PRESETS.map((p) => [p.label, p.range(now)]));

describe('range presets', () => {
  it.each([
    ['Asia/Jakarta', '05:30'],
    ['America/Bogota', '22:30'],
  ])('use the calendar day in %s at %s', (tz, time) => {
    process.env.TZ = tz;
    expect(ranges(new Date(`2026-12-27T${time}:00`))).toEqual({
      'Last 7 days':   ['2026-12-21', '2026-12-27'],
      'Last 30 days':  ['2026-11-28', '2026-12-27'],
      'This month':    ['2026-12-01', '2026-12-27'],
      'Last 3 months': ['2026-09-01', '2026-12-27'],
      'This year':     ['2026-01-01', '2026-12-27'],
    });
  });

  it('counts back whole months from the 31st, and across a new year', () => {
    expect(ranges(new Date(2026, 4, 31))['Last 3 months']).toEqual(['2026-02-01', '2026-05-31']);
    expect(ranges(new Date(2026, 0, 31))['Last 3 months']).toEqual(['2025-10-01', '2026-01-31']);
  });
});
