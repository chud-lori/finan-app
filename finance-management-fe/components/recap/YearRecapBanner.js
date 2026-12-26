'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { SkeletonBanner } from '@/components/Skeleton';
import { getYearRecap } from '@/lib/api';
import { inTime } from '@/lib/inTime';
import { hideRecap, shouldOfferRecap } from '@/lib/recapSeason';

export default function YearRecapBanner({ onDone }) {
  const [recap, setRecap] = useState(null);

  useEffect(() => {
    if (!shouldOfferRecap()) { onDone(); return; }
    let alive = true;
    // Asked first, so the banner never leads to a year with nothing to play.
    inTime(getYearRecap())
      .then((res) => res.data, () => null)
      .then((data) => {
        if (!alive) return;
        if (data?.available) setRecap(data);
        else onDone();
      });
    return () => { alive = false; };
  }, [onDone]);

  if (!recap) return <SkeletonBanner />;

  const dismiss = () => {
    hideRecap();
    onDone();
  };

  const most = Math.max(...recap.months.map(m => m.expense), 1);

  return (
    <section className="relative mb-6 rounded-3xl bg-teal-800 text-white overflow-hidden">
      <Link href="/recap" onClick={() => hideRecap()} className="flex flex-col sm:flex-row sm:items-end gap-6 sm:gap-12 px-6 pt-6 sm:px-8 sm:pt-8 rounded-3xl focus:outline-none focus-visible:ring-4 focus-visible:ring-inset focus-visible:ring-white">
        <span className="shrink-0 pr-10 sm:pr-0 sm:pb-8">
          <span className="block text-3xl sm:text-4xl font-extrabold tracking-tight">
            {recap.inProgress ? `Your ${recap.year} so far` : `Your ${recap.year} in review`}
          </span>
          <span className="block mt-1 text-sm sm:text-base text-teal-50">Every month of your money, as a short story.</span>
          <span className="inline-flex items-center gap-2 mt-5 h-11 pl-4 pr-5 rounded-full bg-[#ffffff] text-sm font-bold text-[#115e59]">
            <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M7 4.5v15l12-7.5z" />
            </svg>
            Play the story
          </span>
        </span>
        {/* Spending by month, as a shape only: no amounts on the dashboard card. */}
        <span aria-hidden="true" className="sm:flex-1 flex items-end gap-1.5 sm:gap-2 h-20 sm:h-36 sm:mr-10">
          {recap.months.map((m, i) => (
            <span
              key={m.yearMonth}
              className={`recap-bar flex-1 rounded-t-md ${m.expense === most ? 'bg-amber-300' : 'bg-teal-500'}`}
              style={{ height: `${Math.max((m.expense / most) * 100, 4)}%`, animationDelay: `${i * 50}ms` }}
            />
          ))}
        </span>
      </Link>
      <button
        type="button"
        onClick={dismiss}
        aria-label="Dismiss year in review"
        className="absolute top-2 right-2 w-11 h-11 flex items-center justify-center rounded-full hover:bg-teal-700 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
      >
        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
        </svg>
      </button>
    </section>
  );
}
