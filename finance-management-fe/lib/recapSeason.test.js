import { describe, it, expect } from 'vitest';
import { recapSeasonYear } from './recapSeason';

describe('recapSeasonYear', () => {
  it('opens on 1 December and closes after 31 January', () => {
    expect(recapSeasonYear(new Date(2026, 10, 30, 23, 59))).to.equal(null);
    expect(recapSeasonYear(new Date(2026, 11, 1))).to.equal(2026);
    expect(recapSeasonYear(new Date(2027, 0, 31, 23, 59))).to.equal(2026);
    expect(recapSeasonYear(new Date(2027, 1, 1))).to.equal(null);
  });
});
