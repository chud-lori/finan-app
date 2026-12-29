'use client';
import { useState, useEffect, useCallback } from 'react';
import LoadFailed from '@/components/LoadFailed';
import { getZakat } from '@/lib/api';
import MoneyInput from '@/components/MoneyInput';
import { useCurrency } from '@/components/CurrencyContext';
import { ProgressBar, StatRow, ToolCard } from '@/components/planner/ToolParts';

// An ESTIMATE, not a fatwa — nisab/haul nuance is not modelled.
export default function ZakatTool() {
  const { formatAmount, currency } = useCurrency();
  const [data,    setData]    = useState(null);
  const [loading, setLoading] = useState(true);
  const [failed,  setFailed]  = useState(null); // the request that failed, so Retry repeats it
  const [nisab,   setNisab]   = useState(0);
  const [hidden,  setHidden]  = useState(false);

  const load = useCallback((nisabVal = null) => {
    setLoading(true);
    return getZakat(nisabVal)
      .then(res => { setData(res.data ?? null); setFailed(null); })
      .catch(() => setFailed({ nisabVal }))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => { load(null); }, [load]);

  if (hidden) {
    return (
      <ToolCard>
        <p className="text-xs text-gray-500 text-center py-2">
          Zakat estimate hidden.{' '}
          <button type="button" onClick={() => setHidden(false)} className="text-teal-600 font-medium underline underline-offset-2">Show again</button>
        </p>
      </ToolCard>
    );
  }

  if (loading && !data) {
    return (
      <ToolCard>
        <div className="h-4 w-40 bg-gray-100 rounded animate-pulse mb-3" />
        <div className="h-24 bg-gray-50 rounded-xl animate-pulse" />
      </ToolCard>
    );
  }

  return (
    <div className="space-y-4">
      {/* Estimate + not-a-fatwa disclaimer — shown first, deliberately */}
      <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4">
        <div className="flex items-start gap-2.5">
          <span className="text-base shrink-0">ℹ️</span>
          <div>
            <p className="text-xs font-semibold text-amber-800">This is an estimate, not a fatwa</p>
            <p className="text-xs text-amber-700 mt-0.5">
              Zakat-maal is commonly 2.5% of qualifying wealth held for one lunar year (haul) above the nisab threshold.
              This figure is a rough planning aid from your Net Worth holdings — it does not track haul and applies nisab
              only if you enter it. For anything binding, consult a scholar or your local amil. Optional for everyone —
              hide it any time.
            </p>
            <button type="button" onClick={() => setHidden(true)}
              className="text-xs text-amber-700 font-medium underline underline-offset-2 mt-1.5">
              Hide this tool
            </button>
          </div>
        </div>
      </div>

      {failed ? (
        <ToolCard>
          <LoadFailed what="your zakat estimate" onRetry={() => load(failed.nisabVal)} />
        </ToolCard>
      ) : data && !data.hasHoldings ? (
        <div className="rounded-xl bg-gray-50 border border-gray-200 p-3">
          <p className="text-xs text-gray-500">
            No Net Worth holdings saved yet. Add what you own under <strong>Net Worth</strong> on your Profile page and
            this will estimate 2.5% of your zakatable assets.
          </p>
        </div>
      ) : data && (
        <>
          <div className="rounded-2xl border-2 border-emerald-300 bg-emerald-50 p-5 text-center">
            <p className="text-xs text-emerald-700 font-medium mb-1">Estimated zakat due · {data.year}</p>
            <p className="text-3xl font-black text-emerald-700 tabular-nums">{formatAmount(data.zakatDue)}</p>
            <p className="text-xs text-emerald-600 mt-1">2.5% of a {formatAmount(data.zakatableBase)} zakatable base</p>
            {data.meetsNisab === false && (
              <p className="text-xs text-amber-600 mt-1.5">Below the nisab you entered — nothing is due this year.</p>
            )}
          </div>

          <ToolCard>
            <h4 className="text-sm font-semibold text-gray-700 mb-3">How the base is built</h4>
            <StatRow label="Zakatable assets" value={formatAmount(data.zakatableAssets)}
              sub="Cash, emergency fund, investments, and money owed to you" />
            <StatRow label="Deductible debts" value={`−${formatAmount(data.deductibleDebts)}`}
              sub="Short-term / consumer debts" />
            <StatRow label="Zakatable base" value={formatAmount(data.zakatableBase)} valueClass="text-gray-900" />
            <StatRow label="Rate" value="2.5%" />
          </ToolCard>

          <ToolCard>
            <div className="flex items-center justify-between mb-3">
              <h4 className="text-sm font-semibold text-gray-700">Your giving this year</h4>
              <span className="text-xs text-gray-400">{data.coverage}% of estimate</span>
            </div>
            <div className="mb-2">
              <div className="flex justify-between text-xs text-gray-500 mb-1.5">
                <span>{formatAmount(data.givingYtd)} given</span>
                <span>{formatAmount(data.zakatDue)} estimated</span>
              </div>
              <ProgressBar value={data.givingYtd} max={data.zakatDue || 1} color="emerald" />
            </div>
            {data.remaining > 0 ? (
              <p className="text-xs text-gray-500 mt-2">
                About <strong className="text-gray-700">{formatAmount(data.remaining)}</strong> left against this year&apos;s estimate.
              </p>
            ) : data.zakatDue > 0 ? (
              <p className="text-xs text-emerald-600 font-semibold mt-2">✓ Your recorded giving already meets the estimate.</p>
            ) : null}
            {data.socialCategories?.length === 0 && (
              <p className="text-xs text-gray-400 mt-2">
                Giving is counted from expenses in categories grouped as <strong>social</strong> (zakat, donation, sharing).
                Assign that group to your giving categories on the <a href="/insights" className="text-teal-600 underline underline-offset-2">Insights page</a> so it&apos;s tracked here.
              </p>
            )}
          </ToolCard>

          {/* Optional nisab refinement */}
          <ToolCard>
            <p className="text-xs text-gray-500 mb-2">
              Optional: enter today&apos;s nisab (the value of ~85 g gold) to apply the threshold. Below it, no zakat is due.
            </p>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 text-sm pointer-events-none">{currency}</span>
                <MoneyInput aria-label="Nisab today" value={nisab}
                  onChange={setNisab}
                  placeholder="0"
                  className="w-full pl-12 pr-3 py-2 rounded-xl border border-gray-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 bg-white" />
              </div>
              <button type="button" onClick={() => load(nisab || null)}
                className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition-colors">
                Apply
              </button>
            </div>
            {data.nisab != null && (
              <p className="text-xs text-gray-400 mt-1.5">Applying a nisab of {formatAmount(data.nisab)}.</p>
            )}
          </ToolCard>
        </>
      )}
    </div>
  );
}
