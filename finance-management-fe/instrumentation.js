export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const Sentry = await import('@sentry/nextjs');
    const { redactEvent } = await import('./lib/redactEvent');
    Sentry.init({
      dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
      tracesSampleRate: 0.2,
      integrations: [
        Sentry.httpIntegration(),
      ],
      beforeSend: redactEvent,
      beforeSendTransaction: redactEvent,
      enabled: process.env.NODE_ENV === 'production',
    });
  }
}

export const onRequestError = async (err, request, context) => {
  const { captureRequestError } = await import('@sentry/nextjs');
  captureRequestError(err, request, context);
};
