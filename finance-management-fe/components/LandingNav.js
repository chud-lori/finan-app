'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import Link from 'next/link';
import Image from 'next/image';
import useEscape from '@/components/useEscape';

const LINKS = [['/#insights', 'Insights'], ['/#features', 'Features'], ['/#planning', 'Planning'], ['/about', 'About'], ['/help', 'Help']];

export default function LandingNav({ wrap = 'max-w-6xl mx-auto px-4 sm:px-6' }) {
  const pathname = usePathname();
  const menuButton = useRef(null);
  const [loggedIn, setLoggedIn] = useState(false);
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  useEscape(open, close, menuButton);

  useEffect(() => {
    setLoggedIn(!!localStorage.getItem('username'));
  }, []);

  return (
    <>
      <header className="sticky top-0 z-30 bg-white/90 backdrop-blur-md border-b border-gray-100">
        <div className={`${wrap} h-14 flex items-center justify-between`}>
          <Link href={loggedIn ? '/dashboard' : '/'} className="flex min-h-11 items-center">
            <Image src="/logo.png" alt="Finan App" width={120} height={64} className="h-8 w-auto" priority />
          </Link>

          {/* Desktop nav */}
          <nav className="hidden md:flex items-center gap-6 text-sm text-gray-600 font-medium">
            {LINKS.map(([href, label]) => (
              <Link key={href} href={href} aria-current={pathname === href ? 'page' : undefined}
                className="relative py-1 hover:text-teal-600 aria-[current]:text-teal-600 dark:aria-[current]:text-teal-400 transition-colors after:absolute after:bottom-0 after:left-0 after:h-0.5 after:w-0 after:bg-teal-500 after:transition-all hover:after:w-full aria-[current]:after:w-full">
                {label}
              </Link>
            ))}
          </nav>

          {/* Desktop right buttons */}
          <div className="hidden md:flex items-center gap-2">
            {loggedIn ? (
              <Link href="/dashboard"
                className="px-4 py-1.5 rounded-xl text-sm font-semibold bg-teal-600 hover:bg-teal-700 text-white shadow-sm shadow-teal-300/30 hover:shadow-md hover:shadow-teal-300/50 active:scale-95 transition-all">
                Dashboard
              </Link>
            ) : (
              <>
                <Link href="/login"
                  className="px-3.5 py-1.5 rounded-xl text-sm font-medium text-gray-600 hover:text-gray-900 hover:bg-gray-100 transition-colors">
                  Sign in
                </Link>
                <Link href="/register"
                  className="px-3.5 py-1.5 rounded-xl text-sm font-semibold bg-teal-600 hover:bg-teal-700 text-white shadow-sm shadow-teal-300/30 hover:shadow-md hover:shadow-teal-300/50 active:scale-95 transition-all">
                  Start for free
                </Link>
              </>
            )}
          </div>

          {/* Mobile hamburger */}
          <button
            className="md:hidden -mr-3 p-3 rounded-lg text-gray-600 hover:bg-gray-100 transition-colors"
            ref={menuButton}
            onClick={() => setOpen(v => !v)}
            aria-label="Menu"
            aria-expanded={open}
          >
            {open ? (
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            ) : (
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
              </svg>
            )}
          </button>
        </div>

        {/* Mobile dropdown */}
        <div className={`md:hidden overflow-hidden transition-all duration-250 ease-in-out bg-white border-t border-gray-100 ${open ? 'max-h-[28rem] opacity-100' : 'invisible max-h-0 opacity-0 border-t-0'}`}>
          <nav className="px-4 py-3 flex flex-col gap-1">
            {LINKS.map(([href, label]) => (
              <Link key={href} href={href} onClick={close} aria-current={pathname === href ? 'page' : undefined}
                className="aria-[current]:text-teal-600 dark:aria-[current]:text-teal-400 px-3 py-3 rounded-xl text-sm font-medium text-gray-700 hover:bg-gray-100 transition-colors">
                {label}
              </Link>
            ))}
            <div className="border-t border-gray-100 mt-2 pt-2 flex flex-col gap-1">
              {loggedIn ? (
                <Link href="/dashboard" onClick={() => setOpen(false)}
                  className="px-3 py-3 rounded-xl text-sm font-semibold text-white bg-teal-600 hover:bg-teal-700 text-center">
                  Go to Dashboard
                </Link>
              ) : (
                <>
                  <Link href="/login" onClick={() => setOpen(false)}
                    className="px-3 py-3 rounded-xl text-sm font-medium text-gray-700 hover:bg-gray-100 transition-colors">
                    Sign in
                  </Link>
                  <Link href="/register" onClick={() => setOpen(false)}
                    className="px-3 py-3 rounded-xl text-sm font-semibold text-white bg-teal-600 hover:bg-teal-700 text-center">
                    Start for free
                  </Link>
                </>
              )}
            </div>
          </nav>
        </div>
      </header>

      {/* Backdrop for mobile menu */}
      {open && (
        <div className="md:hidden fixed inset-0 bg-black/20 z-20" onClick={() => setOpen(false)} />
      )}
    </>
  );
}
