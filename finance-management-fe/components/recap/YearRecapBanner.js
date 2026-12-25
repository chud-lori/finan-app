'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { getYearRecap } from '@/lib/api';
import { isRecapSeen, markRecapSeen, recapSeasonYear } from '@/lib/recapSeason';

export default function YearRecapBanner() {
  const [recap, setRecap] = useState(null);

  useEffect(() => {
    const year = recapSeasonYear(new Date());
    if (year === null || isRecapSeen(year)) return;
    let alive = true;
    // Asked first, so the banner never leads to a year with nothing to play.
    getYearRecap()
      .then((res) => { if (alive && res.data?.available) setRecap(res.data); })
      .catch(() => {});
    return () => { alive = false; };
  }, []);

  if (!recap) return null;

  const dismiss = () => {
    markRecapSeen(recap.year);
    setRecap(null);
  };

  return (
    <div className="flex items-center gap-1 mb-6 pr-1 bg-white rounded-2xl border border-gray-200 shadow-sm">
      <Link href="/recap" className="flex-1 min-w-0 pl-5 py-4 rounded-2xl">
        <span className="block text-sm font-bold text-gray-900">
          {recap.inProgress ? `Your ${recap.year} so far` : `Your ${recap.year} in review`}
        </span>
        <span className="block text-sm font-semibold text-teal-700 mt-0.5">Play the story</span>
      </Link>
      <button
        type="button"
        onClick={dismiss}
        aria-label="Dismiss year in review"
        className="w-11 h-11 shrink-0 flex items-center justify-center rounded-xl text-gray-500 hover:bg-gray-100 transition-colors"
      >
        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
        </svg>
      </button>
    </div>
  );
}
