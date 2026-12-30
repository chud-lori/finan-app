// @ts-check

export const SITE_URL = 'https://finance.lori.my.id';

/** The developer's own page. It lists how to reach them. */
export const DEVELOPER_URL = 'https://profile.lori.my.id/';

export const PUBLIC_PAGES = [
  { href: '/about', label: 'About' },
  { href: '/help', label: 'Help / FAQ' },
  { href: '/contact', label: 'Contact' },
  { href: '/privacy', label: 'Privacy Policy' },
  { href: '/terms', label: 'Terms of Service' },
  { href: '/security', label: 'Security' },
];

/** @param {{ title: string, description: string, path: string }} page */
export function pageMetadata({ title, description, path }) {
  const full = `${title} | Finan`;
  return {
    title: full,
    description,
    alternates: { canonical: path },
    openGraph: { title: full, description, url: path, siteName: 'Finan', type: 'website', locale: 'en_US', images: ['/opengraph-image'] },
    twitter: { card: 'summary_large_image', title: full, description, images: ['/opengraph-image'] },
  };
}
