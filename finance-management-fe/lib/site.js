// @ts-check

export const SITE_URL = 'https://finance.lori.my.id';

/**
 * Facts only the operator can supply. While one is null the pages show its placeholder
 * and the legal pages say they are drafts.
 * @type {Record<'operator' | 'email' | 'replyTime' | 'law', string | null>}
 */
export const FACTS = { operator: null, email: null, replyTime: null, law: null };

export const PLACEHOLDERS = {
  operator: '[operator name, to be confirmed]',
  email: '[contact email, to be confirmed]',
  replyTime: '[2 business days, to be confirmed]',
  law: '[Indonesia, to be confirmed]',
};

export const LEGAL_DRAFT = Object.values(FACTS).some((fact) => !fact);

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
