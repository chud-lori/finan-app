'use client';
import { useState, useEffect } from 'react';
import LoadFailed from '@/components/LoadFailed';
import { getGroupSummary, getAnalytics } from '@/lib/api';
import { useCurrency } from '@/components/CurrencyContext';
import { buildRuleSplit } from '@/lib/ruleSplit';
import { monthLabel, AmountInput, ToolCard, SubmitBtn } from '@/components/planner/ToolParts';

const currentYearMonth = () => {
  const d = new Date();
  return { year: d.getFullYear(), month: d.getMonth() + 1, ym: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}` };
};

// `other` is unclassified and reported separately — a wrong bucket is worse than a gap.
const RULE_BUCKET_STYLE = {
  needs:   { label: 'Needs',   target: 50, sub: 'Essential — rent, groceries, utilities, transport', bar: 'bg-teal-500',    text: 'text-teal-700',    bg: 'bg-teal-50',    border: 'border-teal-200'    },
  wants:   { label: 'Wants',   target: 30, sub: 'Discretionary + social — dining, hobbies, sharing',  bar: 'bg-amber-400',   text: 'text-amber-700',   bg: 'bg-amber-50',   border: 'border-amber-200'   },
  savings: { label: 'Savings', target: 20, sub: 'Savings categories + this month\'s surplus',          bar: 'bg-emerald-500', text: 'text-emerald-700', bg: 'bg-emerald-50', border: 'border-emerald-200' },
};

export default function BudgetRuleTool({ identity, profileFailed, loadProfile }) {
  const { formatAmount, currency } = useCurrency();
  const [real,    setReal]    = useState(null);
  const [loading, setLoading] = useState(true);
  const [failed,  setFailed]  = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [showWhatIf, setShowWhatIf] = useState(false);
  const [income,  setIncome]  = useState(0);
  const [manual,  setManual]  = useState(null);

  useEffect(() => {
    let cancelled = false;
    const { year, month, ym } = currentYearMonth();

    Promise.all([
      getGroupSummary(ym).catch(() => null),
      getAnalytics(year, month).catch(() => null),
    ]).then(([groupRes, analyticsRes]) => {
      if (cancelled) return;
      setFailed(!groupRes || !analyticsRes);
      const groups      = groupRes?.data ?? null;
      const monthIncome = Math.round(analyticsRes?.data?.monthStats?.income ?? 0);
      const avgIncome   = Math.round(identity?.avgMonthlyIncome ?? 0);
      // Salary lands mid-month, so fall back to the tracked average rather than showing 0% saved.
      const usedAverage = monthIncome <= 0 && avgIncome > 0;
      const incomeBasis = monthIncome > 0 ? monthIncome : avgIncome;

      if (!groups || (incomeBasis <= 0 && (groups.total ?? 0) <= 0)) {
        setReal(null);
      } else {
        setReal({ ...buildRuleSplit(groups, incomeBasis), month: ym, usedAverage });
      }
      setLoading(false);
    });

    return () => { cancelled = true; };
  }, [identity, attempt]);

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!income) return;
    setManual({ needs: Math.round(income * 0.5), wants: Math.round(income * 0.3), savings: Math.round(income * 0.2), income });
  };

  const hasReal = Boolean(real && real.incomeBasis > 0);
  // The profile holds the average income, which only matters when this month has none.
  const missing = failed || (!hasReal && profileFailed);

  const retry = () => {
    setLoading(true);
    setAttempt(n => n + 1);
    if (profileFailed) loadProfile();
  };

  return (
    <div className="space-y-4">
      {loading && (
        <ToolCard>
          <div className="h-4 w-40 bg-gray-100 rounded animate-pulse mb-3" />
          <div className="h-20 bg-gray-50 rounded-xl animate-pulse" />
        </ToolCard>
      )}

      {!loading && missing && (
        <ToolCard>
          <LoadFailed what="your split" onRetry={retry} />
        </ToolCard>
      )}

      {!loading && !missing && hasReal && (
        <>
          <div className="rounded-2xl border-2 border-teal-200 bg-teal-50 p-4">
            <p className="text-xs font-semibold text-teal-700 mb-1">Your actual split — {monthLabel(real.month)}</p>
            <p className="text-xs text-teal-600">
              Built from your category groups and {real.usedAverage ? 'your average monthly income' : 'this month\'s recorded income'} of {formatAmount(real.incomeBasis)}.
            </p>
            {real.usedAverage && (
              <p className="text-xs text-teal-500 mt-1">No income recorded this month yet — using your tracked average instead.</p>
            )}
          </div>

          {/* Actual composition, one bar. Widths are the real percentages, so a
              month that overspends visibly runs past the 100% mark. */}
          <ToolCard>
            <div className="flex justify-between text-xs text-gray-500 mb-2">
              <span>Actual</span>
              <span>Target 50 / 30 / 20</span>
            </div>
            <div className="w-full h-3 rounded-full bg-gray-100 overflow-hidden flex">
              {real.buckets.map(({ key, pct }) => (
                <div key={key} className={RULE_BUCKET_STYLE[key].bar} style={{ width: `${Math.min(pct, 100)}%` }} />
              ))}
              {real.unclassifiedPct > 0 && (
                <div className="bg-gray-300" style={{ width: `${Math.min(real.unclassifiedPct, 100)}%` }} />
              )}
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2.5">
              {real.buckets.map(({ key, pct }) => (
                <span key={key} className="text-xs text-gray-500 flex items-center gap-1.5">
                  <span className={`w-2 h-2 rounded-full ${RULE_BUCKET_STYLE[key].bar}`} />
                  {RULE_BUCKET_STYLE[key].label} {pct}%
                </span>
              ))}
              {real.unclassifiedPct > 0 && (
                <span className="text-xs text-gray-500 flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-gray-300" />
                  Unclassified {real.unclassifiedPct}%
                </span>
              )}
            </div>
          </ToolCard>

          <div className="space-y-3">
            {real.buckets.map(({ key, amount, pct }) => {
              const s = RULE_BUCKET_STYLE[key];
              const delta = pct - s.target;
              const good = key === 'savings' ? delta >= 0 : delta <= 0;
              const targetAmount = Math.round(real.incomeBasis * s.target / 100);
              return (
                <div key={key} className={`rounded-2xl border p-4 ${s.bg} ${s.border}`}>
                  <div className="flex items-center justify-between mb-2 gap-3">
                    <div className="min-w-0">
                      <span className={`text-sm font-bold ${s.text}`}>{s.label} — {pct}% <span className="font-normal text-gray-400">vs {s.target}% target</span></span>
                      <p className="text-xs text-gray-500 mt-0.5">{s.sub}</p>
                    </div>
                    <div className="text-right shrink-0">
                      <span className={`text-lg font-black ${s.text} tabular-nums`}>{formatAmount(amount)}</span>
                      <p className="text-xs text-gray-400 tabular-nums">target {formatAmount(targetAmount)}</p>
                    </div>
                  </div>
                  <div className="w-full bg-white/60 rounded-full h-1.5 overflow-hidden">
                    <div className={`h-1.5 rounded-full ${s.bar}`} style={{ width: `${Math.min(pct, 100)}%` }} />
                  </div>
                  <p className={`text-xs mt-2 ${good ? 'text-emerald-600' : 'text-rose-600'}`}>
                    {delta === 0
                      ? 'Exactly on target'
                      : `${Math.abs(delta)} pt${Math.abs(delta) === 1 ? '' : 's'} ${delta > 0 ? 'above' : 'below'} target — ${formatAmount(Math.abs(amount - targetAmount))} ${delta > 0 ? 'more' : 'less'} than the rule suggests`}
                  </p>
                </div>
              );
            })}
          </div>

          {real.overspent > 0 && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 p-3">
              <p className="text-xs text-rose-700">
                You spent {formatAmount(real.overspent)} more than you earned this month, so there is no surplus to save.
              </p>
            </div>
          )}

          {real.unclassified > 0 && (
            <div className="rounded-xl bg-gray-50 border border-gray-200 p-3">
              <p className="text-xs text-gray-500">
                {formatAmount(real.unclassified)} of spend sits in categories with no group yet, so it is left out of the three buckets.
                Assign them on the <a href="/insights" className="text-teal-600 font-medium underline underline-offset-2">Insights page</a> to sharpen this split.
              </p>
            </div>
          )}
        </>
      )}

      {!loading && !missing && !hasReal && (
        <div className="rounded-xl bg-amber-50 border border-amber-200 p-3">
          <p className="text-xs text-amber-700">
            Not enough data to personalise this yet — record some income and expenses and this will show your real split.
            In the meantime, use the what-if calculator below.
          </p>
        </div>
      )}

      {/* What-if fallback — plain target split for any income figure. */}
      <ToolCard>
        <button type="button" onClick={() => setShowWhatIf(v => !v)}
          className="w-full flex items-center justify-between text-left">
          <span className="text-sm font-semibold text-gray-700">What-if: split any income</span>
          <span className="text-gray-400 text-xs">{showWhatIf ? 'Hide' : 'Show'}</span>
        </button>

        {(showWhatIf || !hasReal) && (
          <div className="mt-4 space-y-4">
            <p className="text-xs text-gray-500">
              The 50/30/20 rule splits take-home income into needs, wants and savings — a simple starting point for any budget.
            </p>
            <form onSubmit={handleSubmit} className="space-y-4">
              <AmountInput label={`Monthly take-home income (${currency})`} value={income} onChange={setIncome} />
              <SubmitBtn label="Calculate Split" />
            </form>

            {manual && (
              <div className="space-y-3">
                {['needs', 'wants', 'savings'].map(key => {
                  const s = RULE_BUCKET_STYLE[key];
                  return (
                    <div key={key} className={`rounded-2xl border p-4 ${s.bg} ${s.border}`}>
                      <div className="flex items-center justify-between mb-2">
                        <div>
                          <span className={`text-sm font-bold ${s.text}`}>{s.target}% — {s.label}</span>
                          <p className="text-xs text-gray-500 mt-0.5">{s.sub}</p>
                        </div>
                        <span className={`text-lg font-black ${s.text} tabular-nums`}>{formatAmount(manual[key])}</span>
                      </div>
                      <div className="w-full bg-white/60 rounded-full h-1.5 overflow-hidden">
                        <div className={`h-1.5 rounded-full ${s.bar}`} style={{ width: `${s.target}%` }} />
                      </div>
                    </div>
                  );
                })}
                <div className="rounded-xl bg-gray-50 border border-gray-200 p-3 text-center">
                  <p className="text-xs text-gray-400">Based on monthly income of</p>
                  <p className="text-base font-bold text-gray-800 mt-0.5 tabular-nums">{formatAmount(manual.income)}</p>
                </div>
              </div>
            )}
          </div>
        )}
      </ToolCard>
    </div>
  );
}
