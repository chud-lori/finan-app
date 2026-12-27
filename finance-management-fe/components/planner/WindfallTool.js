'use client';
import { useState, useEffect, useCallback } from 'react';
import LoadFailed from '@/components/LoadFailed';
import { allocateToGoal, getWindfall } from '@/lib/api';
import MoneyInput from '@/components/MoneyInput';
import { useCurrency } from '@/components/CurrencyContext';
import { suggestSplit } from '@/lib/windfallSplit';
import { formatDay } from '@/lib/format';
import { ToolCard } from '@/components/planner/ToolParts';

// Each tap increments that goal's own savedAmount (never a shared pool) and records the suppressing Allocation.
export default function WindfallTool() {
  const { formatAmount, currency } = useCurrency();
  const [data,    setData]    = useState(null);
  const [amounts, setAmounts] = useState({}); // goalId → amount
  const [loading, setLoading] = useState(true);
  const [failed,  setFailed]  = useState(false);
  const [busy,    setBusy]    = useState(null); // goalId currently allocating
  const [error,   setError]   = useState('');

  const load = useCallback((prefill = false) => {
    return getWindfall()
      .then(res => {
        const d = res.data ?? null;
        setData(d);
        setFailed(false);
        if (prefill && d?.windfall && d.goals?.length) {
          setAmounts(suggestSplit(d.windfall.remaining, d.goals).split);
        }
      })
      .catch(() => setFailed(true))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => { load(true); }, [load]);

  const allocate = async (goalId) => {
    const amount = amounts[goalId];
    if (!amount || !data?.windfall) return;
    setBusy(goalId); setError('');
    try {
      await allocateToGoal({ source: 'windfall', sourceKey: data.windfall.transactionId, goalId, amount });
      setAmounts(a => ({ ...a, [goalId]: 0 }));
      await load(false);
    } catch (err) {
      setError(err.message || 'Could not add it to the goal');
    } finally {
      setBusy(null);
    }
  };

  if (loading) {
    return (
      <ToolCard>
        <div className="h-4 w-40 bg-gray-100 rounded animate-pulse mb-3" />
        <div className="h-24 bg-gray-50 rounded-xl animate-pulse" />
      </ToolCard>
    );
  }

  if (failed) {
    return (
      <ToolCard>
        <LoadFailed what="your windfall" onRetry={() => { setLoading(true); load(true); }} />
      </ToolCard>
    );
  }

  const w = data?.windfall;

  if (!w) {
    return (
      <div className="space-y-4">
        <ToolCard>
          <div className="text-center py-4">
            <div className="text-3xl mb-2">🎁</div>
            <p className="text-sm font-semibold text-gray-800">No recent windfall detected</p>
            <p className="text-xs text-gray-500 mt-1 max-w-sm mx-auto">
              When a deposit lands that&apos;s well above your usual income — a bonus, THR, or tax refund — it shows up here
              with a one-tap plan to split it into your goals before it gets absorbed into everyday spending.
            </p>
          </div>
        </ToolCard>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Detected windfall */}
      <div className="rounded-2xl border-2 border-indigo-300 bg-indigo-50 p-5 text-center">
        <p className="text-xs text-indigo-500 font-medium mb-1">Windfall detected</p>
        <p className="text-3xl font-black text-indigo-700 tabular-nums">{formatAmount(w.amount)}</p>
        <p className="text-xs text-indigo-600 mt-1">
          {formatDay(w.date, { year: true })} · about {w.ratio}× your usual income of {formatAmount(w.typical)}
        </p>
        {w.allocated > 0 && (
          <p className="text-xs text-indigo-500 mt-1.5">
            {formatAmount(w.allocated)} added to goals so far · {formatAmount(w.remaining)} left
          </p>
        )}
      </div>

      {data.goals.length === 0 ? (
        <div className="rounded-xl bg-amber-50 border border-amber-200 p-3">
          <p className="text-xs text-amber-700">
            You have no active goals to split this into yet. Create one in the <strong>Savings Goal</strong> tool — an
            emergency fund or a debt-payoff goal both work. Then come back here.
          </p>
        </div>
      ) : (
        <>
          <ToolCard>
            <div className="flex items-center justify-between mb-3">
              <h4 className="text-sm font-semibold text-gray-700">Split into your goals</h4>
              <span className="text-xs text-gray-400">{formatAmount(w.remaining)} left</span>
            </div>
            <p className="text-xs text-gray-500 mb-4">
              Amounts are pre-filled to fill each goal in turn — adjust any of them, then tap to add it to that goal.
              The money is added to the goal&apos;s own saved total; nothing leaves any account.
            </p>
            <div className="space-y-2.5">
              {data.goals.map(g => {
                const need = Math.max((g.price || 0) - (g.savedAmount || 0), 0);
                return (
                  <div key={g.id} className="rounded-xl border border-gray-200 p-3">
                    <div className="flex items-center justify-between mb-1.5 gap-2">
                      <p className="text-sm font-medium text-gray-800 truncate">{g.description}</p>
                      <span className="text-xs text-gray-400 shrink-0">
                        {formatAmount(g.savedAmount || 0)} / {formatAmount(g.price)}
                      </span>
                    </div>
                    <div className="flex gap-2">
                      <div className="relative flex-1">
                        <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400 text-xs pointer-events-none">{currency}</span>
                        <MoneyInput aria-label={`Amount for ${g.description}`} value={amounts[g.id] || 0}
                          onChange={v => setAmounts(a => ({ ...a, [g.id]: v }))}
                          placeholder={`Up to ${need ? formatAmount(need) : '—'}`}
                          className="w-full pl-10 pr-2 py-1.5 rounded-lg border border-gray-300 text-xs tabular-nums focus:outline-none focus:ring-2 focus:ring-indigo-500 bg-white" />
                      </div>
                      <button type="button" onClick={() => allocate(g.id)}
                        disabled={busy !== null || !amounts[g.id]}
                        className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold transition-colors disabled:opacity-50">
                        {busy === g.id ? '…' : 'Add'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
            {error && <p className="text-xs text-red-500 mt-2">{error}</p>}
          </ToolCard>

          <div className="rounded-xl bg-gray-50 border border-gray-200 p-3">
            <p className="text-xs text-gray-500">
              The money itself is already in your balance from when you logged it. Adding it here only counts part of it
              toward your goals, so it is not spent day to day.
            </p>
          </div>
        </>
      )}
    </div>
  );
}
