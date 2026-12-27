// @ts-check
// Loaded only once something has failed, so a page that works never downloads Sentry.
import {
  captureException, dedupeIntegration, eventFiltersIntegration, httpContextIntegration, init, linkedErrorsIntegration,
} from '@sentry/nextjs';
import { redactEvent } from '@/lib/redactEvent';

init({
  dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
  // Errors only: no tracing, no Session Replay, and no record of clicks or requests.
  defaultIntegrations: false,
  integrations: [dedupeIntegration(), eventFiltersIntegration(), httpContextIntegration(), linkedErrorsIntegration()],
  beforeSend: (event) => {
    // A search or category name can be in the query.
    if (event.request?.url) event.request.url = event.request.url.split(/[?#]/)[0];
    if (event.request?.headers) delete event.request.headers.Referer;
    return redactEvent(event);
  },
});

export { captureException };
