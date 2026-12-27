import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { dismissedNudges, dismissNudge } from './nudgeDismissals';

const DEC = new Date(2026, 11, 27);
let store;

beforeEach(() => {
  store = { username: 'sam' };
  vi.stubGlobal('localStorage', { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; } });
});
afterEach(() => vi.unstubAllGlobals());

describe('nudge dismissals', () => {
  it('hides a nudge until the month turns', () => {
    dismissNudge('emergency_fund', DEC);
    dismissNudge('savings_rate_good', DEC);
    expect(dismissedNudges(DEC)).toEqual(['emergency_fund', 'savings_rate_good']);
    expect(dismissedNudges(new Date(2027, 0, 1))).toEqual([]);
    expect(dismissedNudges(new Date(2027, 11, 1))).toEqual([]);
  });

  it('keeps two people on one browser apart', () => {
    dismissNudge('emergency_fund', DEC);
    store.username = 'kim';
    expect(dismissedNudges(DEC)).toEqual([]);
  });

  it('reads damaged storage as nothing dismissed', () => {
    store['nudges_dismissed_sam'] = '{';
    expect(dismissedNudges(DEC)).toEqual([]);
  });
});
