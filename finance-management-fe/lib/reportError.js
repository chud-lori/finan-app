// @ts-check

/** @type {Promise<typeof import('./sentryBrowser')>|null} */
let sentry = null;

/** Sends an error to Sentry from the browser. @param {unknown} error */
export const reportError = (error) => {
  if (process.env.NODE_ENV !== 'production' || !process.env.NEXT_PUBLIC_SENTRY_DSN) return;
  sentry ??= import('@/lib/sentryBrowser');
  sentry.then(({ captureException }) => { captureException(error); }).catch(() => { sentry = null; });
};
