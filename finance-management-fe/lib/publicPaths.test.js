import { describe, expect, it } from 'vitest';
import { isPublicPath } from './publicPaths';

describe('isPublicPath', () => {
  it.each(['/', '/login', '/unsubscribe', '/privacy', '/terms', '/help', '/contact', '/reset-password', '/verify-email', '/auth/callback'])('%s opens without a session', (path) => {
    expect(isPublicPath(path)).toBe(true);
  });

  it.each(['/dashboard', '/recap', '/settings', '/loginx'])('%s needs one', (path) => {
    expect(isPublicPath(path)).toBe(false);
  });
});
