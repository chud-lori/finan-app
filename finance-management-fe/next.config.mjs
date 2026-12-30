import { withSentryConfig } from '@sentry/nextjs';

const GOOGLE = 'https://accounts.google.com/gsi';
const DEV = process.env.NODE_ENV === 'development';

// Both addresses are fixed at build time, like everywhere else in the app.
const connect = [
  process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001',
  process.env.NEXT_PUBLIC_SENTRY_DSN,
].map(address => URL.parse(address)?.origin).filter(Boolean);

const ENFORCED_POLICY = [
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "object-src 'none'",
  "form-action 'self'",
].join('; ');

// Only reported to the browser console for now. Inline scripts stay allowed: Next writes them into every
// page, and a nonce would make each static page render again on every request.
const REPORTED_POLICY = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${DEV ? " 'unsafe-eval'" : ''} ${GOOGLE}/client`,
  `style-src 'self' 'unsafe-inline' ${GOOGLE}/style`,
  `connect-src 'self' ${connect.join(' ')} ${GOOGLE}/`,
  // Google's script loads an image from a data address.
  "img-src 'self' data:",
  // The video library starts its timer worker from a blob address.
  "worker-src 'self' blob:",
  `frame-src ${GOOGLE}/`,
].join('; ');

// Every page except the public ones in app/(public) and the landing page.
const UNLISTED = [
  'add', 'analytics', 'auth', 'dashboard', 'forgot-password', 'import', 'insights', 'login', 'profile', 'projects',
  'range', 'recap', 'recommendation', 'register', 'reset-password', 'settings', 'unsubscribe', 'verify-email',
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'standalone', // enables minimal Docker image via .next/standalone
  poweredByHeader: false,

  // Lets `next upgrade --agent=security` recognise this app as already patched.
  experimental: { agentUpgrade: 'security' },

  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options',        value: 'DENY'    },
          { key: 'Content-Security-Policy',             value: ENFORCED_POLICY },
          { key: 'Content-Security-Policy-Report-Only', value: REPORTED_POLICY },
          { key: 'Referrer-Policy',        value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy',     value: 'camera=(), microphone=(), geolocation=()' },
          { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
          // 'same-origin' severs the opener relationship and breaks the Google Identity popup.
          { key: 'Cross-Origin-Opener-Policy', value: 'same-origin-allow-popups' },
        ],
      },
      {
        source: `/:page(${UNLISTED.join('|')})/:rest*`,
        headers: [{ key: 'X-Robots-Tag', value: 'noindex' }],
      },
    ];
  },
};

export default withSentryConfig(nextConfig, {
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,

  authToken: process.env.SENTRY_AUTH_TOKEN,

  silent: !process.env.CI,

  sourcemaps: {
    disable: process.env.NODE_ENV !== 'production',
  },

  telemetry: false,

  // Navigations are not traced in the browser, only errors are reported.
  suppressOnRouterTransitionStartWarning: true,
});
