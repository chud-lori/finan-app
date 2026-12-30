import { SITE_URL } from '@/lib/site';

// Private pages are not listed here: a crawler has to open them to see their noindex header (next.config.mjs).
export default function robots() {
  return {
    rules: { userAgent: '*', allow: '/', disallow: '/api/' },
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
