'use client';
import { useLogout } from '@/lib/useLogout';

// The desktop logout is in the `hidden md:flex` Navbar menu, so bottom-nav pages need this one.
export default function MobileLogoutButton() {
  const { leaving, leave } = useLogout();

  return (
    <button
      onClick={leave}
      disabled={leaving}
      className="md:hidden w-full flex items-center justify-center gap-2 py-3 rounded-2xl border border-red-200 text-red-600 text-sm font-semibold hover:bg-red-50 transition-colors disabled:opacity-60"
    >
      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
          d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
      </svg>
      {leaving ? 'Logging out…' : 'Log out'}
    </button>
  );
}
