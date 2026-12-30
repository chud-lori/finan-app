import Link from 'next/link';
import Image from 'next/image';
import { DEVELOPER_URL, PUBLIC_PAGES } from '@/lib/site';

const FOOTER_LINKS = {
  Product: [
    { label: 'Features',       href: '/#features' },
    { label: 'Planning Tools', href: '/#tools' },
    { label: 'How it works',   href: '/#how' },
    { label: 'Dashboard',      href: '/dashboard' },
  ],
  Account: [
    { label: 'Sign in',        href: '/login' },
    { label: 'Create account', href: '/register' },
  ],
  Finan: PUBLIC_PAGES.slice(0, 3),
  Legal: PUBLIC_PAGES.slice(3),
};

export default function PublicFooter() {
  return (
    <footer className="bg-teal-950">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-12 pb-10">
        <div className="grid grid-cols-2 lg:grid-cols-6 gap-10">
          <div className="col-span-2">
            <div className="mb-4">
              <Link href="/" className="inline-flex min-h-11 items-center">
                <Image src="/logo.png" alt="Finan App" width={140} height={74} className="h-8 w-auto brightness-0 invert" />
              </Link>
            </div>
            <p className="text-sm leading-relaxed text-gray-400 max-w-xs mb-3">
              A free personal finance tracker built to help you take full control of your money, without complexity, ads, or paywalls.
            </p>
            <p className="text-sm leading-relaxed text-gray-400 max-w-xs">
              Planning tools, multi-currency support, smart insights, optional AI, CSV import/export. Free forever.
            </p>
            <p className="mt-5 text-xs font-medium text-teal-400">Free · No ads · No paywalls</p>
          </div>
          {Object.entries(FOOTER_LINKS).map(([section, links]) => (
            <div key={section}>
              <p className="text-gray-200 text-sm font-semibold mb-1 md:mb-4">{section}</p>
              <ul className="md:space-y-1.5">
                {links.map(({ label, href }) => (
                  <li key={label}>
                    <Link href={href} className="inline-block py-3 text-sm md:py-1 text-gray-400 underline decoration-transparent underline-offset-4 hover:text-teal-400 hover:decoration-current transition-colors duration-200">{label}</Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
      <div className="max-w-6xl mx-auto px-4 sm:px-6"><div className="border-t border-teal-900" /></div>
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
        <div className="flex items-center gap-4 text-xs text-gray-400">
          <span>© {new Date().getFullYear()} Finan App</span>
        </div>
        <div className="flex items-center gap-2 text-xs text-gray-400">
          <span>Built by</span>
          <a href={DEVELOPER_URL} target="_blank" rel="noopener noreferrer"
            className="-m-3.5 p-3.5 text-teal-400 font-semibold hover:text-teal-300 transition-colors">Lori</a>
        </div>
      </div>
    </footer>
  );
}
