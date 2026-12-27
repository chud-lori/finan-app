import { reportError } from '@/lib/reportError';

// Scripts from other sites report no error object, and there is nothing useful to send without one.
window.addEventListener('error', (event) => { if (event.error) reportError(event.error); });
window.addEventListener('unhandledrejection', (event) => reportError(event.reason));
