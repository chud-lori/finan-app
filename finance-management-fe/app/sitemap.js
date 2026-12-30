import { PUBLIC_PAGES, SITE_URL } from '@/lib/site';

export default function sitemap() {
  return ['', ...PUBLIC_PAGES.map(({ href }) => href)].map((path) => ({ url: `${SITE_URL}${path}` }));
}
