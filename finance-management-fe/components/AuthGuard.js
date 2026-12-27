'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { checkAuth } from '@/lib/api';
import { inTime } from '@/lib/inTime';
import { SkeletonLine } from '@/components/Skeleton';
import Navbar from '@/components/Navbar';
import PageTransition from '@/components/PageTransition';

function PageSkeleton() {
  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-4 animate-pulse">
      <SkeletonLine className="h-5 w-40 mb-6" />
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {[0, 1, 2].map(i => (
          <div key={i} className="bg-white rounded-2xl border border-gray-200 p-5">
            <SkeletonLine className="h-3.5 w-24 mb-3" />
            <SkeletonLine className="h-6 w-32" />
          </div>
        ))}
      </div>
      <div className="bg-white rounded-2xl border border-gray-200 overflow-hidden">
        <div className="px-5 py-4 border-b border-gray-100">
          <SkeletonLine className="h-4 w-28" />
        </div>
        {[0, 1, 2, 3, 4].map(i => (
          <div key={i} className="flex gap-4 px-5 py-3.5 border-b border-gray-50">
            <SkeletonLine className="h-3 w-4" />
            <SkeletonLine className="h-3 flex-1" />
            <SkeletonLine className="h-3 w-20" />
            <SkeletonLine className="h-3 w-24" />
          </div>
        ))}
      </div>
    </div>
  );
}

function Unreachable({ onRetry }) {
  return (
    <main role="alert" className="max-w-md mx-auto px-6 py-24 text-center">
      <h1 className="text-lg font-bold text-gray-900">Can&apos;t reach the server</h1>
      <p className="mt-2 text-sm text-gray-500">Check your connection, then try again.</p>
      <button
        type="button"
        onClick={onRetry}
        className="mt-6 px-5 py-2.5 rounded-xl bg-teal-600 text-white text-sm font-semibold hover:bg-teal-700"
      >
        Retry
      </button>
    </main>
  );
}

export default function AuthGuard({ children }) {
  const router = useRouter();
  const pathname = usePathname();
  const [state, setState] = useState('checking');

  const check = useCallback(() => {
    inTime(checkAuth(), 15_000)
      .then((data) => {
        if (data?.data?.user?.name) {
          try { localStorage.setItem('username', data.data.user.name); } catch {}
        }
        setState('ready');
      })
      .catch((err) => {
        // Only the API's own refusal means signed out. Anything else is a bad connection or a restart.
        if (err.status !== 401 && err.status !== 403) {
          setState('unreachable');
          return;
        }
        try { localStorage.removeItem('username'); } catch {}
        const next = typeof window !== 'undefined'
          ? `${window.location.pathname}${window.location.search}${window.location.hash}`
          : '/dashboard';
        router.replace(`/login?next=${encodeURIComponent(next)}`);
      });
  }, [router]);

  useEffect(() => { check(); }, [check]);

  const retry = useCallback(() => {
    setState('checking');
    check();
  }, [check]);

  useEffect(() => {
    if (state !== 'unreachable') return;
    window.addEventListener('online', retry);
    return () => window.removeEventListener('online', retry);
  }, [state, retry]);

  // The guard outlives each page, so opening another one has to try a failed check again.
  const lastPath = useRef(pathname);
  useEffect(() => {
    if (lastPath.current === pathname) return;
    lastPath.current = pathname;
    if (state === 'unreachable') retry();
  }, [pathname, state, retry]);

  const ready = state === 'ready';
  let body = children;
  if (state === 'checking') body = <PageSkeleton />;
  if (state === 'unreachable') body = <Unreachable onRetry={retry} />;

  // The year recap fills the screen, and a transition would clip it to its own box.
  const fullScreen = ready && pathname === '/recap';

  return (
    <div className="min-h-screen bg-gray-50">
      {/* The key makes the bar read the name that the check saved. */}
      {!fullScreen && <Navbar key={String(ready)} />}
      {fullScreen ? body : <PageTransition>{body}</PageTransition>}
    </div>
  );
}
