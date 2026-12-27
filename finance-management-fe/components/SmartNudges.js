'use client';
import { useEffect, useState, useRef, useCallback } from 'react';
import Link from 'next/link';
import { getSmartRecommendations } from '@/lib/api';
import { setPlannerPrefill } from '@/lib/plannerPrefill';
import { dismissedNudges, dismissNudge } from '@/lib/nudgeDismissals';
import { useFormatAmount } from '@/components/CurrencyContext';

const TYPE = {
  warning: {
    bg:     'from-amber-50 to-orange-50',
    border: 'border-amber-200',
    badge:  'bg-amber-100 text-amber-700',
    dot:    'bg-amber-400',
    label:  'Action needed',
  },
  success: {
    bg:     'from-teal-50 to-emerald-50',
    border: 'border-teal-200',
    badge:  'bg-teal-100 text-teal-700',
    dot:    'bg-teal-400',
    label:  'On track',
  },
  info: {
    bg:     'from-blue-50 to-indigo-50',
    border: 'border-blue-200',
    badge:  'bg-blue-100 text-blue-700 dark:bg-blue-900/40',
    dot:    'bg-blue-400',
    label:  'Insight',
  },
  tip: {
    bg:     'from-violet-50 to-purple-50',
    border: 'border-violet-200',
    badge:  'bg-violet-100 text-violet-700 dark:bg-violet-900/40 dark:text-violet-300',
    dot:    'bg-violet-400',
    label:  'Tip',
  },
};

const INTERVAL_MS = 6000;

function NudgeFigures({ figures, formatAmount }) {
  if (figures.amount != null) {
    return (
      <div className="mt-1 flex flex-wrap items-baseline gap-x-2 tabular-nums">
        <span className="text-sm font-bold text-gray-900">{formatAmount(figures.amount)}</span>
        <span className="text-xs text-gray-500">{figures.amountLabel}</span>
      </div>
    );
  }

  if (figures.from == null || figures.to == null) return null;

  const change = figures.to - figures.from;
  return (
    <div className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 tabular-nums">
      <span className="text-sm font-bold text-gray-900">
        {change >= 0 ? '+' : '−'}{formatAmount(Math.abs(change))}
      </span>
      <span className="text-xs text-gray-500">
        {figures.fromLabel} {formatAmount(figures.from)} · {figures.toLabel} {formatAmount(figures.to)}
      </span>
    </div>
  );
}

export default function SmartNudges() {
  const formatAmount = useFormatAmount();
  const [recs,    setRecs]    = useState([]);
  const [idx,     setIdx]     = useState(0);
  const [loading, setLoading] = useState(true);
  const [leaving, setLeaving] = useState(false); // slide-out direction
  const [dir,     setDir]     = useState('next'); // 'next' | 'prev'
  const timerRef   = useRef(null);
  const navigateRef = useRef(null);

  useEffect(() => {
    getSmartRecommendations()
      .then(res => {
        const hidden = dismissedNudges();
        setRecs((res.data?.recommendations ?? []).filter(rec => !hidden.includes(rec.id)));
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const resetTimer = useCallback(() => {
    clearInterval(timerRef.current);
    timerRef.current = setInterval(() => navigateRef.current?.('next'), INTERVAL_MS);
  }, []);

  useEffect(() => {
    if (recs.length <= 1) return;
    timerRef.current = setInterval(() => navigateRef.current?.('next'), INTERVAL_MS);
    return () => clearInterval(timerRef.current);
  }, [recs.length]);

  const navigate = (direction) => {
    if (leaving) return;
    setDir(direction);
    setLeaving(true);
    setTimeout(() => {
      setIdx(i => direction === 'next'
        ? (i + 1) % recs.length
        : (i - 1 + recs.length) % recs.length
      );
      setLeaving(false);
    }, 200);
    resetTimer();
  };
  // Keep the ref current so the interval always calls the latest navigate.
  navigateRef.current = navigate;

  const dismiss = () => {
    const rest = recs.filter(rec => rec !== recs[idx]);
    dismissNudge(recs[idx].id);
    setRecs(rest);
    setIdx(rest.length ? idx % rest.length : 0);
  };

  const goTo = (i) => {
    if (i === idx || leaving) return;
    setDir(i > idx ? 'next' : 'prev');
    setLeaving(true);
    setTimeout(() => { setIdx(i); setLeaving(false); }, 200);
    resetTimer();
  };

  if (loading) {
    return (
      <div className="mb-6 h-24 bg-white rounded-2xl border border-gray-200 shadow-sm animate-pulse" />
    );
  }

  if (!recs.length) return null;

  const rec = recs[idx];
  const cfg = TYPE[rec.type] || TYPE.tip;

  const slideOut = leaving
    ? dir === 'next' ? 'translate-x-[-18px] opacity-0' : 'translate-x-[18px] opacity-0'
    : 'translate-x-0 opacity-100';

  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: `
        .nudge-content { transition: transform 200ms ease, opacity 200ms ease; }
      `}} />
      <div className="mb-6">
        <div className={`relative bg-gradient-to-r ${cfg.bg} dark:from-slate-800 dark:to-slate-800 rounded-2xl border ${cfg.border} dark:border-slate-700 px-4 pt-3.5 pb-3 shadow-sm overflow-hidden`}>

          {/* Subtle background pattern */}
          <div aria-hidden className="absolute inset-0 opacity-[0.03] pointer-events-none"
            style={{ backgroundImage: 'radial-gradient(circle, #000 1px, transparent 1px)', backgroundSize: '18px 18px' }} />

          <div className={`nudge-content relative ${slideOut}`}>
            <div className="flex items-start gap-3">

              {/* Icon */}
              <div className="w-9 h-9 rounded-xl bg-white/70 dark:bg-slate-700 flex items-center justify-center text-xl shrink-0 shadow-sm">
                {rec.icon}
              </div>

              {/* Content */}
              <div className="flex-1 min-w-0">
                <div className="sm:flex sm:items-center gap-2 mb-0.5">
                  <span className={`text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded-md ${cfg.badge}`}>
                    {cfg.label}
                  </span>
                  <p className="text-sm font-semibold text-gray-900 sm:truncate">{rec.title}</p>
                </div>
                <p className="text-xs text-gray-500 leading-relaxed">{rec.body}</p>
                {rec.figures && <NudgeFigures figures={rec.figures} formatAmount={formatAmount} />}
                {rec.cta && (
                  <Link href={rec.cta.href}
                    // Not onClick: a click that opens a new tab would leave the amounts waiting in this one.
                    onNavigate={() => setPlannerPrefill(rec.cta.prefill)}
                    className="inline-flex items-center gap-1 mt-1.5 text-xs font-semibold text-teal-600 hover:text-teal-700 transition-colors">
                    {rec.cta.label}
                    <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M17 8l4 4m0 0l-4 4m4-4H3" />
                    </svg>
                  </Link>
                )}
              </div>

              {/* Arrows and dismiss */}
              <div className="flex items-center gap-0.5 shrink-0 self-center">
                {recs.length > 1 && (<>
                  <button
                    onClick={() => navigate('prev')}
                    className="p-1.5 rounded-lg hover:bg-white/60 dark:hover:bg-slate-700 transition-colors text-gray-400 hover:text-gray-700"
                    aria-label="Previous recommendation"
                  >
                    <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M15 19l-7-7 7-7" />
                    </svg>
                  </button>
                  <button
                    onClick={() => navigate('next')}
                    className="p-1.5 rounded-lg hover:bg-white/60 dark:hover:bg-slate-700 transition-colors text-gray-400 hover:text-gray-700"
                    aria-label="Next recommendation"
                  >
                    <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M9 5l7 7-7 7" />
                    </svg>
                  </button>
                </>)}
                <button
                  onClick={dismiss}
                  disabled={leaving}
                  className="p-1.5 rounded-lg hover:bg-white/60 dark:hover:bg-slate-700 transition-colors text-gray-400 hover:text-gray-700"
                  title="Hide until next month"
                  aria-label="Hide this until next month"
                >
                  <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>
            </div>
          </div>

          {/* Dot indicators */}
          {recs.length > 1 && (
            <div className="flex items-center justify-center gap-1.5 mt-2.5">
              {recs.map((_, i) => (
                <button
                  key={i}
                  onClick={() => goTo(i)}
                  className={`rounded-full transition-all duration-300 ${
                    i === idx ? `w-5 h-1.5 ${cfg.dot}` : 'w-1.5 h-1.5 bg-gray-300 hover:bg-gray-400'
                  }`}
                  aria-label={`Go to recommendation ${i + 1}`}
                />
              ))}
            </div>
          )}

          {/* Count badge top-right */}
          {recs.length > 1 && (
            <span className="absolute top-3 right-3 text-[10px] text-gray-400 font-medium tabular-nums">
              {idx + 1}/{recs.length}
            </span>
          )}
        </div>
      </div>
    </>
  );
}
