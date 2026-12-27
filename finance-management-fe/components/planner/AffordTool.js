'use client';
import { useState } from 'react';
import { getRecommendation } from '@/lib/api';
import { useCurrency } from '@/components/CurrencyContext';
import { formatDay, toCents } from '@/lib/format';
import { ProgressBar, StatRow, AmountInput, ToolCard, SubmitBtn } from '@/components/planner/ToolParts';

function UseSavedBudgetBtn({ savedBudget, onUse }) {
  const { formatAmount, currency } = useCurrency();
  if (!savedBudget) return null;
  return (
    <button type="button" onClick={onUse}
      className="text-xs text-teal-600 hover:text-teal-700 font-medium underline underline-offset-2 mb-2 block">
      Use my saved budget ({formatAmount(savedBudget)})
    </button>
  );
}

const VELOCITY_CONFIG = {
  on_track:  { label: 'On track',          color: 'text-emerald-600', bg: 'bg-emerald-50', dot: 'bg-emerald-400' },
  fast:      { label: 'Spending fast',      color: 'text-amber-600',  bg: 'bg-amber-50',   dot: 'bg-amber-400'  },
  very_fast: { label: 'Spending very fast', color: 'text-rose-600',   bg: 'bg-rose-50',    dot: 'bg-rose-400'   },
};

export default function AffordTool({ savedBudget }) {
  const { formatAmount, currency } = useCurrency();
  const [monthly, setMonthly] = useState(0);
  const [spend,   setSpend]   = useState(0);
  const [result,  setResult]  = useState(null);
  const [loading, setLoading] = useState(false);
  const [error,   setError]   = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault(); setError(''); setLoading(true);
    try {
      const res = await getRecommendation(monthly, spend);
      setResult(res.data);
    } catch (err) { setError(err.message); }
    finally { setLoading(false); }
  };

  const budget      = monthly;
  const canAfford   = result?.canAfford === 1;
  const velocity    = result ? (VELOCITY_CONFIG[result.velocityStatus] ?? VELOCITY_CONFIG.on_track) : null;

  // Only the first is about the budget. The rest answer whether the money exists.
  const VERDICTS = {
    fits_budget:         { tone: 'good',  icon: '✅', title: 'Go ahead, it fits this month' },
    from_savings:        { tone: 'mixed', icon: '💰', title: 'Yes, but it comes out of savings' },
    from_investments:    { tone: 'mixed', icon: '📈', title: 'Yes, by drawing on your investments' },
    uses_emergency_fund: { tone: 'warn',  icon: '🛡️', title: 'Only by dipping into your emergency fund' },
    not_enough:          { tone: 'bad',   icon: '❌', title: 'Not enough set aside for this' },
    over_budget:         { tone: 'warn',  icon: '⚠️', title: 'Over budget for this month' },
  };
  const TONE = {
    good:  { border: 'border-emerald-300 bg-emerald-50', head: 'text-emerald-700', body: 'text-emerald-600' },
    mixed: { border: 'border-teal-300 bg-teal-50',       head: 'text-teal-700',    body: 'text-teal-600'    },
    warn:  { border: 'border-amber-300 bg-amber-50',     head: 'text-amber-700',   body: 'text-amber-600'   },
    bad:   { border: 'border-rose-300 bg-rose-50',       head: 'text-rose-700',    body: 'text-rose-600'    },
  };

  const verdict = result ? (VERDICTS[result.verdict] ?? VERDICTS.over_budget) : null;
  const tone    = verdict ? TONE[verdict.tone] : null;

  // Both fields are absent until the server sends them.
  const { cashSource, liveBalance } = result ?? {};
  const cashLine = !cashSource ? null
    : cashSource.from === 'networth'
      ? `Using ${formatAmount(cashSource.amount)} cash from Net Worth${cashSource.savedAt ? `, saved ${formatDay(cashSource.savedAt)}` : ''}.${
        liveBalance != null && toCents(liveBalance) !== toCents(cashSource.amount) ? ` Your balance now is ${formatAmount(liveBalance)}.` : ''}`
      : `Using your balance now, ${formatAmount(cashSource.amount)}.`;
  const verdictUsesCash = !['fits_budget', 'over_budget'].includes(result?.verdict);

  let verdictSub = '';
  if (result) {
    const overBy = formatAmount(Math.abs(result.budgetRemaining - result.desiredSpend));
    if (result.verdict === 'fits_budget') {
      verdictSub = `You'll have ${formatAmount(result.budgetRemaining - result.desiredSpend)} projected remaining after this`;
    } else if (result.verdict === 'from_savings') {
      verdictSub = `${overBy} over this month's budget, but you hold ${formatAmount(result.cashOnHand)} in cash`;
    } else if (result.verdict === 'from_investments') {
      verdictSub = `Your ${formatAmount(result.cashOnHand)} in cash doesn't cover it, but your ${formatAmount(result.investments)} in investments does, without touching your safety net`;
    } else if (result.verdict === 'uses_emergency_fund') {
      const liquid = result.investments > 0
        ? `${formatAmount(result.cashOnHand + result.investments)} in cash and investments`
        : `${formatAmount(result.cashOnHand)} in cash`;
      verdictSub = `Your ${liquid} doesn't cover it. The rest would come from your ${formatAmount(result.emergencyFund)} safety net`;
    } else if (result.verdict === 'not_enough') {
      verdictSub = `You hold ${formatAmount(result.cashOnHand + result.investments + result.emergencyFund)} against a ${formatAmount(result.desiredSpend)} purchase`;
    } else {
      verdictSub = `${overBy} over budget. Add your balances in Net Worth and this can tell you whether you have the money`;
    }
  }

  return (
    <div className="space-y-4">
      <ToolCard>
        {error && <div className="mb-4 p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">{error}</div>}
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <UseSavedBudgetBtn savedBudget={savedBudget} onUse={() => setMonthly(savedBudget)} />
            <AmountInput label={`Monthly budget (${currency})`} value={monthly} onChange={setMonthly} />
          </div>
          <AmountInput label={`Amount you want to spend (${currency})`} value={spend} onChange={setSpend} />
          <SubmitBtn loading={loading} label="Analyse" />
        </form>
      </ToolCard>

      {result && (
        <div className="space-y-4">
          <div className={`rounded-2xl border-2 p-5 text-center ${tone.border}`}>
            <div className="text-3xl mb-2">{verdict.icon}</div>
            <h3 className={`font-bold text-lg ${tone.head}`}>{verdict.title}</h3>
            <p className={`text-sm mt-1 ${tone.body}`}>{verdictSub}</p>
            {verdictUsesCash && cashLine && <p className="text-xs mt-2 text-gray-600">{cashLine}</p>}
          </div>

          <ToolCard>
            <h4 className="text-sm font-semibold text-gray-700 mb-4">This month&apos;s snapshot</h4>
            <div className="mb-3">
              <div className="flex justify-between text-xs text-gray-500 mb-1.5">
                <span>Spent so far</span>
                <span>{formatAmount(result.actualSpend)} / {formatAmount(budget)}</span>
              </div>
              <ProgressBar value={result.actualSpend} max={budget}
                color={result.actualSpend > budget ? 'rose' : result.actualSpend / budget > 0.8 ? 'amber' : 'teal'} />
            </div>
            <StatRow label="Actual spend this month" value={formatAmount(result.actualSpend)}
              sub={`${result.daysElapsed} day${result.daysElapsed !== 1 ? 's' : ''} elapsed`} />
            <StatRow label="Average spend per day" value={`${formatAmount(result.dailyBurnRate)} / day`} />
            <StatRow label="Projected month total" value={formatAmount(result.projectedTotal)}
              sub={result.projectionConfidence === 'low'
                ? `Rough: only ${result.daysElapsed} days to go on`
                : `${result.daysRemaining} days remaining`}
              valueClass={result.projectedTotal > budget ? 'text-rose-600' : 'text-gray-900'} />
            <StatRow label="Projected budget left" value={formatAmount(result.budgetRemaining)}
              valueClass={result.budgetRemaining < 0 ? 'text-rose-600' : 'text-emerald-600'} />
          </ToolCard>

          <ToolCard>
            <h4 className="text-sm font-semibold text-gray-700 mb-4">Savings rate impact</h4>
            <div className="flex items-center gap-4">
              <div className="flex-1 text-center">
                <p className="text-xs text-gray-400 mb-1">Without purchase</p>
                <p className={`text-2xl font-bold ${result.savingsRateWithout >= 20 ? 'text-emerald-600' : result.savingsRateWithout >= 0 ? 'text-amber-500' : 'text-rose-600'}`}>
                  {result.savingsRateWithout}%
                </p>
              </div>
              <div className="text-gray-300 text-xl">→</div>
              <div className="flex-1 text-center">
                <p className="text-xs text-gray-400 mb-1">With purchase</p>
                <p className={`text-2xl font-bold ${result.savingsRateWith >= 20 ? 'text-emerald-600' : result.savingsRateWith >= 0 ? 'text-amber-500' : 'text-rose-600'}`}>
                  {result.savingsRateWith}%
                </p>
              </div>
            </div>
            {result.savingsRateWithout - result.savingsRateWith > 0 && (
              <p className="text-xs text-center text-gray-400 mt-3">
                This purchase drops your savings rate by {result.savingsRateWithout - result.savingsRateWith} percentage points
              </p>
            )}
          </ToolCard>

          {result.knowsBalances && (
            <ToolCard>
              <h4 className="text-sm font-semibold text-gray-700 mb-4">What you have to spend</h4>
              <StatRow label="Cash on hand" value={formatAmount(result.cashOnHand)} sub={verdictUsesCash ? null : cashLine} />
              {result.investments > 0 && (
                <StatRow label="Investments" value={formatAmount(result.investments)}
                  sub="Spendable, but days away rather than today" />
              )}
              {result.emergencyFund > 0 && (
                <StatRow label="Emergency fund" value={formatAmount(result.emergencyFund)}
                  sub="Kept separate. Spending it is a different decision" />
              )}
            </ToolCard>
          )}

          <div className={`rounded-2xl border border-gray-200 p-4 flex items-center gap-3 ${velocity.bg}`}>
            <span className={`w-2.5 h-2.5 rounded-full flex-shrink-0 ${velocity.dot}`} />
            <div>
              <p className={`text-sm font-semibold ${velocity.color}`}>Spending pace: {velocity.label}</p>
              <p className="text-xs text-gray-500 mt-0.5">
                {formatAmount(result.dailyBurnRate)} a day so far. Your budget allows about {formatAmount(Math.round(budget / 30))} a day
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
