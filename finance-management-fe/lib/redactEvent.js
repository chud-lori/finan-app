// @ts-check

// Links in our emails carry a secret: /reset-password/<token>, /verify-email/<token>, /unsubscribe?token=<token>.
const TOKEN_PATH = /(\/(?:reset-password|verify-email)\/)[^/?#\s"']+/g;
const TOKEN_QUERY = /((?:^|[?&])token=)[^&#\s"']+/g;
// Everything after ? or # in an address: a search, a category name or a filter can be there.
const ADDRESS_QUERY = /((?:https?:\/)?\/[^\s"'?#]*)[?#][^\s"']*/g;
// The secret on its own, as the Next.js router sends it in a header.
const TOKEN_ALONE = /[0-9a-f]{64,}/g;

const HIDDEN = '[redacted]';
const PRIVATE_KEYS = new Set([
  'cookie', 'cookies', 'set-cookie', 'authorization',
  'query_string', 'http.query', 'url.query', 'http.fragment', 'url.fragment', 'next-router-state-tree',
]);

/** @param {string} text */
export const redactText = (text) => text
  .replace(ADDRESS_QUERY, '$1')
  .replace(TOKEN_PATH, `$1${HIDDEN}`)
  .replace(TOKEN_QUERY, `$1${HIDDEN}`)
  .replace(TOKEN_ALONE, HIDDEN);

/** @param {any} value @param {WeakSet<object>} seen @returns {any} */
const redact = (value, seen) => {
  if (typeof value === 'string') return redactText(value);
  if (!value || typeof value !== 'object' || seen.has(value)) return value;
  seen.add(value);
  for (const key of Object.keys(value)) {
    // Sentry's own live objects, removed before the event is sent.
    if (key === 'sdkProcessingMetadata') continue;
    value[key] = PRIVATE_KEYS.has(key.toLowerCase()) ? HIDDEN : redact(value[key], seen);
  }
  return value;
};

/**
 * Removes link secrets, address queries and cookies from anything about to be sent to Sentry.
 * @template T
 * @param {T} event @returns {T}
 */
export const redactEvent = (event) => redact(event, new WeakSet());
