// @ts-check

const PUBLIC = ['/', '/login', '/register', '/forgot-password', '/privacy', '/terms', '/unsubscribe'];
const PUBLIC_PREFIXES = ['/reset-password', '/verify-email', '/auth/'];

/**
 * Pages that open without a session, so a refused request there must not lead to login.
 * @param {string} path
 */
export const isPublicPath = (path) =>
  PUBLIC.includes(path) || PUBLIC_PREFIXES.some((prefix) => path.startsWith(prefix));
