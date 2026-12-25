import { describe, it, expect } from 'vitest';
import { recapSeasonKey } from './recapSeason';

describe('recapSeasonKey', () => {
  it('opens on 1 December and closes after 31 January', () => {
    expect(recapSeasonKey(new Date(2026, 10, 30, 23, 59))).to.equal(null);
    expect(recapSeasonKey(new Date(2026, 11, 1))).to.be.a('string');
    expect(recapSeasonKey(new Date(2027, 0, 31, 23, 59))).to.be.a('string');
    expect(recapSeasonKey(new Date(2027, 1, 1))).to.equal(null);
  });

  it('separates the running year from the finished one', () => {
    expect(recapSeasonKey(new Date(2026, 11, 20))).not.to.equal(recapSeasonKey(new Date(2027, 0, 3)));
  });
});
