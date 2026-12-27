'use client';
import { useState } from 'react';
import { useCurrency } from '@/components/CurrencyContext';
import { StatRow, AmountInput, ToolCard, SubmitBtn } from '@/components/planner/ToolParts';

export default function FireTool() {
  const { formatAmount, currency } = useCurrency();
  const [annualExpense, setAnnualExpense] = useState(0);
  const [currentSaved,  setCurrentSaved]  = useState(0);
  const [annualSaving,  setAnnualSaving]  = useState(0);
  const [returnRate,    setReturnRate]    = useState('7');
  const [withdrawRate,  setWithdrawRate]  = useState('4');
  const [result,        setResult]        = useState(null);

  const handleSubmit = (e) => {
    e.preventDefault();
    const expense  = annualExpense;
    const saved    = currentSaved;
    const saving   = annualSaving;
    const r        = parseFloat(returnRate) / 100 || 0.07;
    const wr       = parseFloat(withdrawRate) / 100 || 0.04;
    if (!expense) return;

    const fireNumber = expense / wr;
    let portfolio = saved;
    let years = 0;
    while (portfolio < fireNumber && years < 100) {
      portfolio = portfolio * (1 + r) + saving;
      years++;
    }
    const monthly = Math.round(expense / 12);
    setResult({ fireNumber, years, portfolio: Math.round(portfolio), expense, monthly, wr, r, saving });
  };

  return (
    <div className="space-y-4">
      <ToolCard>
        <p className="text-xs text-gray-500 mb-4">
          <strong className="text-gray-700">FIRE</strong> = Financial Independence, Retire Early. Your FIRE number is the portfolio size that funds your lifestyle forever.
        </p>
        <form onSubmit={handleSubmit} className="space-y-4">
          <AmountInput label={`Annual living expenses (${currency})`} value={annualExpense} onChange={setAnnualExpense}
            hint="12× your monthly expenses" />
          <AmountInput label={`Current investments / savings (${currency})`} value={currentSaved} onChange={setCurrentSaved} />
          <AmountInput label={`Annual savings / investments (${currency})`} value={annualSaving} onChange={setAnnualSaving} />
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="fire-return" className="block text-sm font-medium text-gray-700 mb-1.5">Expected return (%/yr)</label>
              <input id="fire-return" type="number" value={returnRate} onChange={e => setReturnRate(e.target.value)}
                step="0.5" min="1" max="20" placeholder="7"
                className="w-full px-3 py-2.5 rounded-xl border border-gray-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500 bg-white" />
            </div>
            <div>
              <label htmlFor="fire-withdrawal" className="block text-sm font-medium text-gray-700 mb-1.5">Withdrawal rate (%)</label>
              <input id="fire-withdrawal" type="number" value={withdrawRate} onChange={e => setWithdrawRate(e.target.value)}
                step="0.1" min="1" max="10" placeholder="4"
                className="w-full px-3 py-2.5 rounded-xl border border-gray-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500 bg-white" />
            </div>
          </div>
          <SubmitBtn label="Calculate FIRE Number" />
        </form>
      </ToolCard>

      {result && (
        <div className="space-y-4">
          <div className="rounded-2xl border-2 border-teal-300 bg-teal-50 p-5 text-center">
            <p className="text-xs text-teal-500 font-medium mb-1">Your FIRE number</p>
            <p className="text-3xl font-black text-teal-700">{formatAmount(result.fireNumber)}</p>
            <p className="text-sm text-teal-600 mt-1">
              {result.years >= 100 ? 'Increase savings to reach FIRE' : `Reach in ~${result.years} year${result.years !== 1 ? 's' : ''}`}
            </p>
          </div>

          <ToolCard>
            <StatRow label="Annual expenses" value={formatAmount(result.expense)} />
            <StatRow label="Monthly expenses" value={formatAmount(result.monthly)} />
            <StatRow label="Annual savings" value={formatAmount(result.saving)} />
            <StatRow label="Expected return" value={`${(result.r * 100).toFixed(1)}% / yr`} />
            <StatRow label="Withdrawal rate" value={`${(result.wr * 100).toFixed(1)}%`}
              sub="% of portfolio withdrawn per year" />
          </ToolCard>

          {result.years < 100 && (
            <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3">
              <p className="text-xs text-emerald-700">
                <strong>Rule of 25:</strong> You need 25× your annual expenses ({formatAmount(result.expense)} × 25 = {formatAmount(result.expense * 25)}).
                At {(result.wr * 100).toFixed(1)}% withdrawal that&apos;s {formatAmount(result.monthly)}/month for life.
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
