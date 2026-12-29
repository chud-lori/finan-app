'use client';

// Currency lives only on the tiles — narrative lines come back currency-free.

import { useState, useEffect } from 'react';
import { getRecap } from '@/lib/api';
import { useFormatAmount } from '@/components/CurrencyContext';
import { describeChange } from '@/lib/materiality';
import { inTime } from '@/lib/inTime';
import { SkeletonBanner } from '@/components/Skeleton';
import Tooltip from '@/components/Tooltip';

const TONE = {
  positive: 'text-emerald-600 dark:text-emerald-400',
  negative: 'text-rose-600 dark:text-rose-400',
  neutral: 'text-gray-900 dark:text-slate-100',
};

const CHANGE_TONE = {
  positive: 'text-emerald-600',
  negative: 'text-rose-600',
  neutral: 'text-gray-400',
};

function Tile({ tile, recapFloor, formatAmount }) {
  const tone = TONE[tile.tone] || TONE.neutral;
  const change = describeChange({ current: tile.value, baseline: tile.baseline, floor: tile.floor ?? recapFloor });
  const restsOnOnePurchase = tile.count === 1;
  const showPercent = change.percent != null && !restsOnOnePurchase;

  let main;
  if (tile.format === 'currency') main = formatAmount(tile.value);
  else if (tile.format === 'percent') main = `${tile.value}%`;
  else main = tile.unit ? `${tile.value} ${tile.unit}` : `${tile.value}${tile.max ? `/${tile.max}` : ''}`;

  return (
    <div className="rounded-xl border border-gray-100 dark:border-slate-800 bg-gray-50/60 dark:bg-slate-800/40 p-3">
      <p className="text-xs text-gray-400 dark:text-slate-500 mb-1 truncate">{tile.label}</p>
      {tile.text ? (
        <p className="text-sm font-bold text-gray-900 dark:text-slate-100 truncate">{tile.text}</p>
      ) : null}
      <div className="flex items-baseline gap-1.5 flex-wrap">
        <p className={`font-black tabular-nums whitespace-nowrap ${tile.text ? 'text-gray-500 dark:text-slate-400 text-sm' : `text-base sm:text-lg ${tone}`}`}>{main}</p>
        {change.material && (
          <span className={`text-xs font-semibold tabular-nums ${CHANGE_TONE[tile.tone] || CHANGE_TONE.neutral}`}>
            {change.direction === 'up' ? '+' : '−'}{formatAmount(Math.abs(change.change))}
          </span>
        )}
      </div>
      {change.material && (
        <p className="text-[11px] text-gray-400 dark:text-slate-500 tabular-nums">
          from {formatAmount(change.from)}{showPercent ? ` · ${change.percent > 0 ? '+' : ''}${change.percent}%` : ''}
        </p>
      )}
      {restsOnOnePurchase && (
        <p className="text-[11px] font-semibold text-amber-600 dark:text-amber-400">on a single purchase</p>
      )}
    </div>
  );
}

export default function MoneyRecap({ onEmpty, onDismiss }) {
  const formatAmount = useFormatAmount();
  const [data, setData] = useState(null);

  useEffect(() => {
    let alive = true;
    inTime(getRecap())
      .then((res) => res.data, () => null)
      .then((recap) => {
        if (!alive) return;
        if (recap?.available) setData(recap);
        else onEmpty();
      });
    return () => { alive = false; };
  }, [onEmpty]);

  if (!data) return <SkeletonBanner />;

  return (
    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-gray-200 dark:border-slate-700 shadow-sm p-5 mb-6">
      <div className="flex items-center justify-between gap-3 mb-3">
        <div className="flex items-center gap-2 mb-1">
          <h2 className="text-base font-bold text-gray-900 dark:text-slate-100">✨ Money Recap</h2>
          <Tooltip text="A plain-language wrap-up of your month, stitched from your own numbers: spending vs last month, top category, streak, net worth and more. The app calculates it from your entries, without AI." align="left" fixed />
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {data.monthLabel && (
            <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-violet-100 dark:bg-violet-950/50 text-violet-700 dark:text-violet-400 shrink-0">
              {data.monthLabel}
            </span>
          )}
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss money recap"
            className="-my-3 -mr-3 w-11 h-11 flex items-center justify-center rounded-full text-gray-400 hover:text-gray-700 dark:hover:text-slate-200 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-500"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
      </div>

      {/* Narrative — currency-free, so it reads correctly in any currency */}
      <ul className="space-y-1.5 mb-5">
        {data.narrative.map((line, i) => (
          <li key={i} className="text-sm text-gray-600 dark:text-slate-300 flex gap-2">
            <span className="text-violet-400 shrink-0">•</span>
            <span>{line}</span>
          </li>
        ))}
      </ul>

      {/* Stat tiles — the FE formats currency here */}
      <div className="grid grid-cols-1 min-[380px]:grid-cols-2 sm:grid-cols-3 gap-2.5 sm:gap-3">
        {data.tiles.map((t) => <Tile key={t.key} tile={t} recapFloor={data.materialityFloor || 0} formatAmount={formatAmount} />)}
      </div>
    </div>
  );
}
