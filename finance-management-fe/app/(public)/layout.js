import LandingNav from '@/components/LandingNav';
import PageTransition from '@/components/PageTransition';
import PublicFooter from '@/components/PublicFooter';

export default function PublicLayout({ children }) {
  return (
    <div className="min-h-screen bg-white flex flex-col">
      <a href="#content" className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:px-4 focus:py-2 focus:rounded-lg focus:bg-teal-600 focus:text-white">
        Skip to content
      </a>
      <LandingNav />
      <PageTransition>
        <main id="content" tabIndex={-1} className="outline-none">{children}</main>
      </PageTransition>
      <PublicFooter />
    </div>
  );
}
