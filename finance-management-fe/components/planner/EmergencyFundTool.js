'use client';
import { useState, useEffect, useCallback } from 'react';
import LoadFailed from '@/components/LoadFailed';
import { getProfile, addGoal, getAllGoals, getNetWorth } from '@/lib/api';
import { useCurrency } from '@/components/CurrencyContext';
import { toCents } from '@/lib/format';
import { monthsFromNow, ProgressBar, AmountInput, ToolCard, SubmitBtn } from '@/components/planner/ToolParts';

export default function EmergencyFundTool({ prefill }) {
  const { formatAmount, currency } = useCurrency();
  const [expenses, setExpenses] = useState(prefill?.monthly ?? 0);
  const [current,  setCurrent]  = useState(prefill?.saved ?? 0);
  const [saving,   setSaving]   = useState(0);
  const [result,   setResult]   = useState(null);

  // Saving must write a real Goal, or the dashboard nudge never clears.
  const [goal,      setGoal]      = useState(null);
  const [goalsLoaded, setGoalsLoaded] = useState(false);
  const [goalsFailed, setGoalsFailed] = useState(false);
  const [savingGoal, setSavingGoal]   = useState(null); // 3 | 6 | null
  const [goalError, setGoalError] = useState('');

  const [sources, setSources] = useState(null);

  const loadGoal = useCallback(() => {
    return getAllGoals()
      .then(res => {
        // `kind` is the structured signal — never match on the goal's name.
        const found = (res.data?.goals ?? []).find(g => g.kind === 'emergency');
        setGoal(found ?? null);
        setGoalsFailed(false);
      })
      .catch(() => setGoalsFailed(true))
      .finally(() => setGoalsLoaded(true));
  }, []);

  useEffect(() => { loadGoal(); }, [loadGoal]);

  useEffect(() => {
    let cancelled = false;
    Promise.all([getNetWorth().catch(() => null), getProfile().catch(() => null)])
      .then(([nw, prof]) => {
        if (cancelled) return;
        const emergencyHoldings = (nw?.data?.assets ?? [])
          .filter(a => a.type === 'emergency_fund')
          .reduce((s, a) => s + (Number(a.amount) || 0), 0);
        const avgExpense = Math.round(prof?.data?.identity?.avgMonthlyExpense ?? 0);
        setSources({ emergencyHoldings, avgExpense });

        // Never overwrite the user's typing or the nudge's figures: both beat a generic prefill.
        if (emergencyHoldings > 0) {
          setCurrent(c => c || emergencyHoldings);
        }
        if (avgExpense > 0) {
          setExpenses(e => e || avgExpense);
        }
      });
    return () => { cancelled = true; };
  }, []);

  const handleSaveGoal = async (months, target) => {
    setSavingGoal(months); setGoalError('');
    try {
      await addGoal(`Emergency fund (${months} months)`, toCents(target), 'emergency');
      await loadGoal();
      // The save buttons disappear once a goal exists, so scroll the confirmation into view.
      document.getElementById('emergency-goal-banner')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } catch (err) {
      setGoalError(err.message || 'Failed to save goal');
    } finally {
      setSavingGoal(null);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    const monthlyExp    = expenses;
    const currentSaved  = current;
    const monthlySaving = saving;
    if (!monthlyExp) return;

    const target3 = monthlyExp * 3;
    const target6 = monthlyExp * 6;
    const gap3 = Math.max(target3 - currentSaved, 0);
    const gap6 = Math.max(target6 - currentSaved, 0);
    const months3 = monthlySaving > 0 ? gap3 / monthlySaving : null;
    const months6 = monthlySaving > 0 ? gap6 / monthlySaving : null;
    const pct3 = target3 > 0 ? Math.min(Math.round((currentSaved / target3) * 100), 100) : 0;
    const pct6 = target6 > 0 ? Math.min(Math.round((currentSaved / target6) * 100), 100) : 0;
    setResult({ monthlyExp, currentSaved, monthlySaving, target3, target6, gap3, gap6, months3, months6, pct3, pct6 });
  };

  return (
    <div className="space-y-4">
      {goalsFailed && <ToolCard><LoadFailed what="your goals" onRetry={loadGoal} /></ToolCard>}

      {/* Saved goal state — makes the dashboard nudge explainable and clearable */}
      {goalsLoaded && goal && (
        <div id="emergency-goal-banner" className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4">
          <div className="flex items-start gap-2.5">
            <span className="text-base shrink-0">✅</span>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-emerald-800">Emergency fund goal is being tracked</p>
              <p className="text-xs text-emerald-700 mt-0.5 break-words">
                “{goal.description}” — {formatAmount(goal.savedAmount || 0)} of {formatAmount(goal.price)} saved
              </p>
              <ProgressBar value={goal.savedAmount || 0} max={goal.price} color="emerald" />
              <p className="text-xs text-emerald-600 mt-1.5">
                Update the saved amount in the <strong>Savings Goal</strong> tool.
              </p>
            </div>
          </div>
        </div>
      )}

      <ToolCard>
        <p className="text-xs text-gray-500 mb-4">
          A 3–6 month emergency fund protects you against job loss, medical bills, or unexpected costs. See where you stand.
        </p>
        <form onSubmit={handleSubmit} className="space-y-4">
          <AmountInput label={`Monthly essential expenses (${currency})`} value={expenses} onChange={setExpenses}
            hint={sources?.avgExpense > 0 ? 'Filled from your tracked average monthly spending — edit if your essentials are lower.' : undefined} />
          <AmountInput label={`Current emergency savings (${currency})`} value={current} onChange={setCurrent}
            hint={sources?.emergencyHoldings > 0 ? 'Filled from the emergency-fund rows in your Net Worth.' : undefined} />
          <AmountInput label={`Monthly amount you can save (${currency})`} value={saving} onChange={setSaving} />
          <SubmitBtn label="Check My Fund" />
        </form>
      </ToolCard>

      {result && (
        <div className="space-y-3">
          {[
            { label: '3-Month Fund', sublabel: 'Minimum recommended', months_n: 3, target: result.target3, gap: result.gap3, months: result.months3, pct: result.pct3, color: 'amber' },
            { label: '6-Month Fund', sublabel: 'Ideal safety net',    months_n: 6, target: result.target6, gap: result.gap6, months: result.months6, pct: result.pct6, color: 'teal'  },
          ].map(({ label, sublabel, months_n, target, gap, months, pct, color }) => {
            const reached = gap === 0;
            return (
              <ToolCard key={label}>
                <div className="flex items-start justify-between mb-3">
                  <div>
                    <p className="text-sm font-semibold text-gray-800">{label}</p>
                    <p className="text-xs text-gray-400">{sublabel}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-xs text-gray-400">Target</p>
                    <p className="text-sm font-bold text-gray-800">{formatAmount(target)}</p>
                  </div>
                </div>
                <div className="mb-2">
                  <div className="flex justify-between text-xs text-gray-500 mb-1">
                    <span>{formatAmount(result.currentSaved)} saved</span>
                    <span>{pct}%</span>
                  </div>
                  <ProgressBar value={result.currentSaved} max={target} color={reached ? 'emerald' : color} />
                </div>
                {reached ? (
                  <p className="text-xs text-emerald-600 font-semibold mt-2">✓ Goal reached!</p>
                ) : (
                  <div className="mt-2 space-y-1">
                    <p className="text-xs text-gray-500">Gap: <strong className="text-gray-700">{formatAmount(gap)}</strong></p>
                    {months !== null ? (
                      <p className="text-xs text-gray-500">
                        At {formatAmount(result.monthlySaving)}/mo → <strong className="text-teal-700">{Math.ceil(months)} months</strong> ({monthsFromNow(months)})
                      </p>
                    ) : (
                      <p className="text-xs text-gray-400 italic">Enter a monthly saving amount to see the timeline.</p>
                    )}
                  </div>
                )}

                {/* Persist as a real goal so the dashboard nudge clears. Only for a
                    tier still short of its target — offering to start tracking a
                    fund that is already fully funded contradicts the "Goal reached"
                    line right above it, and would file a goal that is complete on
                    the day it is created. */}
                {goalsLoaded && !goalsFailed && !goal && !reached && (
                  <button
                    type="button"
                    onClick={() => handleSaveGoal(months_n, target)}
                    disabled={savingGoal !== null}
                    className="mt-3 w-full py-2 rounded-xl border border-teal-200 bg-teal-50 text-teal-700 text-xs font-semibold hover:bg-teal-100 transition-colors disabled:opacity-60"
                  >
                    {savingGoal === months_n ? 'Saving…' : `Track this as a goal (${formatAmount(target)})`}
                  </button>
                )}
              </ToolCard>
            );
          })}
          {goalError && <p className="text-xs text-red-500">{goalError}</p>}
          <div className="rounded-xl bg-gray-50 border border-gray-200 p-3 text-center">
            <p className="text-xs text-gray-500">Based on {formatAmount(result.monthlyExp)}/month in essential expenses</p>
          </div>
        </div>
      )}
    </div>
  );
}
