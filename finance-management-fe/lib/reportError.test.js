import { afterEach, describe, expect, it, vi } from 'vitest';

const captureException = vi.fn();
vi.mock('@/lib/sentryBrowser', () => ({ captureException }));

afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); captureException.mockClear(); });

describe('reportError', () => {
  it('sends an error in production', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('NEXT_PUBLIC_SENTRY_DSN', 'https://key@example.com/1');
    const { reportError } = await import('./reportError');
    const error = new Error('broken');
    reportError(error);
    await vi.waitFor(() => expect(captureException).toHaveBeenCalledWith(error));
  });

  it.each([['production', ''], ['development', 'https://key@example.com/1']])('sends nothing in %s with the address "%s"', async (mode, dsn) => {
    vi.stubEnv('NODE_ENV', mode);
    vi.stubEnv('NEXT_PUBLIC_SENTRY_DSN', dsn);
    const { reportError } = await import('./reportError');
    reportError(new Error('broken'));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(captureException).not.toHaveBeenCalled();
  });
});
