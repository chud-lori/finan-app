import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearSession } from './clearSession';

const setUp = (saved) => {
  const replace = vi.fn();
  // Only own enumerable keys are stored values, as in a real Storage object.
  const storage = Object.create({ removeItem(key) { delete this[key]; } });
  vi.stubGlobal('localStorage', Object.assign(storage, saved));
  vi.stubGlobal('window', { location: { replace } });
  return { storage, replace };
};

afterEach(() => vi.unstubAllGlobals());

describe('clearSession', () => {
  it('forgets the person and keeps what belongs to the device', () => {
    const { storage, replace } = setUp({
      username: 'sam', currency: 'USD', numberFormat: 'comma', weekStartsOn: 'sunday',
      gam_health_ack_band: 'healthy', 'gam_budget_dismissed_2026-12': '1', 'gam_streak_dismissed_2026-12-27_open_sam': '1',
      month_recap_hidden_2026_12_sam: '1', year_recap_hidden_2026_12: '1',
      theme: 'dark', last_export_at_sam: '1',
    });
    clearSession();
    expect(Object.keys(storage)).toEqual(['theme', 'last_export_at_sam']);
    expect(replace).toHaveBeenCalledWith('/login');
  });

  it('still leaves when storage is blocked', () => {
    const { replace } = setUp({});
    vi.stubGlobal('localStorage', undefined);
    clearSession('/login?next=%2Fadd');
    expect(replace).toHaveBeenCalledWith('/login?next=%2Fadd');
  });
});
