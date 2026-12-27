'use client';
import { useState } from 'react';
import MoneyInput from '@/components/MoneyInput';
import { useCurrency } from '@/components/CurrencyContext';
import { monthsFromNow, ToolCard, SubmitBtn } from '@/components/planner/ToolParts';

export default function DebtTool() {
  const { formatAmount, currency } = useCurrency();
  const [method, setMethod] = useState('avalanche'); // 'snowball' | 'avalanche'
  const [extra,  setExtra]  = useState(0);
  const [debts,  setDebts]  = useState([
    { id: 1, name: '', balance: 0, rate: '', minPay: 0 },
    { id: 2, name: '', balance: 0, rate: '', minPay: 0 },
  ]);
  const [result, setResult] = useState(null);

  const addDebt = () => setDebts(d => [...d, { id: Date.now(), name: '', balance: 0, rate: '', minPay: 0 }]);
  const removeDebt = (id) => setDebts(d => d.filter(x => x.id !== id));
  const updateDebt = (id, field, val) => setDebts(d => d.map(x => x.id === id ? { ...x, [field]: val } : x));

  const handleSubmit = (e) => {
    e.preventDefault();
    const parsed = debts
      .map(d => ({ name: d.name || 'Debt', balance: d.balance, rate: parseFloat(d.rate) || 0, minPay: d.minPay }))
      .filter(d => d.balance > 0 && d.minPay > 0);
    if (!parsed.length) return;

    const extraAmt = extra;
    const totalMin = parsed.reduce((s, d) => s + d.minPay, 0);

    const sorted = [...parsed].sort((a, b) =>
      method === 'snowball' ? a.balance - b.balance : b.rate - a.rate
    );

    let debtsState = sorted.map(d => ({ ...d, paid: false }));
    let month = 0;
    const MAX_MONTHS = 360;
    while (debtsState.some(d => !d.paid) && month < MAX_MONTHS) {
      month++;
      let available = totalMin + extraAmt;
      debtsState = debtsState.map(d => {
        if (d.paid) return d;
        const interest = d.balance * (d.rate / 100 / 12);
        let bal = d.balance + interest - d.minPay;
        available -= d.minPay;
        return { ...d, balance: Math.max(bal, 0) };
      });
      for (let i = 0; i < debtsState.length; i++) {
        if (!debtsState[i].paid && debtsState[i].balance > 0) {
          debtsState[i] = { ...debtsState[i], balance: Math.max(debtsState[i].balance - available, 0) };
          break;
        }
      }
      debtsState = debtsState.map(d => ({ ...d, paid: d.balance <= 0 }));
    }

    setResult({ months: month, completion: monthsFromNow(month), sorted, totalMin, extraAmt, totalDebt: parsed.reduce((s,d)=>s+d.balance,0) });
  };

  return (
    <div className="space-y-4">
      <ToolCard>
        <p className="text-xs text-gray-500 mb-4">
          <strong className="text-gray-700">Snowball</strong> pays smallest balance first (quick wins).{' '}
          <strong className="text-gray-700">Avalanche</strong> pays highest interest first (saves more money).
        </p>

        {/* Method toggle */}
        <div className="grid grid-cols-2 gap-2 mb-4 p-1 bg-gray-100 rounded-xl">
          {[['avalanche', '❄️ Avalanche', 'Highest rate first'], ['snowball', '⛄ Snowball', 'Smallest balance first']].map(([val, label, sub]) => (
            <button key={val} type="button" onClick={() => setMethod(val)}
              className={`py-2 rounded-lg text-xs font-semibold transition-all text-center ${method === val ? 'bg-white text-teal-700 shadow-sm' : 'text-gray-400 hover:text-gray-600'}`}>
              <div>{label}</div>
              <div className={`text-xs font-normal mt-0.5 ${method === val ? 'text-gray-500' : 'text-gray-400'}`}>{sub}</div>
            </button>
          ))}
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* Debt rows */}
          <div className="space-y-3">
            {debts.map((d, i) => (
              <div key={d.id} className="rounded-xl border border-gray-200 p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-gray-600">Debt {i + 1}</span>
                  {debts.length > 1 && (
                    <button type="button" onClick={() => removeDebt(d.id)}
                      className="text-xs text-gray-400 hover:text-red-500 transition-colors">Remove</button>
                  )}
                </div>
                <input type="text" aria-label={`Debt ${i + 1} name`} placeholder="Name (e.g. Credit card)" value={d.name}
                  onChange={e => updateDebt(d.id, 'name', e.target.value)}
                  className="w-full px-3 py-1.5 rounded-lg border border-gray-200 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500 bg-white" />
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label htmlFor={`debt-balance-${d.id}`} className="block text-xs text-gray-500 mb-1">Balance</label>
                    <MoneyInput id={`debt-balance-${d.id}`} placeholder="0" value={d.balance}
                      onChange={v => updateDebt(d.id, 'balance', v)}
                      className="w-full px-2 py-1.5 rounded-lg border border-gray-200 text-xs focus:outline-none focus:ring-2 focus:ring-teal-500 bg-white" />
                  </div>
                  <div>
                    <label htmlFor={`debt-rate-${d.id}`} className="block text-xs text-gray-500 mb-1">Rate (%/yr)</label>
                    <input id={`debt-rate-${d.id}`} type="number" placeholder="18" step="0.1" min="0" max="100" value={d.rate}
                      onChange={e => updateDebt(d.id, 'rate', e.target.value)}
                      className="w-full px-2 py-1.5 rounded-lg border border-gray-200 text-xs focus:outline-none focus:ring-2 focus:ring-teal-500 bg-white" />
                  </div>
                  <div>
                    <label htmlFor={`debt-min-${d.id}`} className="block text-xs text-gray-500 mb-1">Min pay</label>
                    <MoneyInput id={`debt-min-${d.id}`} placeholder="0" value={d.minPay}
                      onChange={v => updateDebt(d.id, 'minPay', v)}
                      className="w-full px-2 py-1.5 rounded-lg border border-gray-200 text-xs focus:outline-none focus:ring-2 focus:ring-teal-500 bg-white" />
                  </div>
                </div>
              </div>
            ))}
          </div>

          <button type="button" onClick={addDebt}
            className="w-full py-2 rounded-xl border border-dashed border-gray-300 text-xs text-gray-500 hover:border-teal-400 hover:text-teal-600 transition-colors">
            + Add another debt
          </button>

          <div className="relative">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 text-sm pointer-events-none">{currency}</span>
            <MoneyInput placeholder="Extra monthly payment (optional)" aria-label="Extra monthly payment (optional)" value={extra}
              onChange={setExtra}
              className="w-full pl-12 pr-3.5 py-2.5 rounded-xl border border-gray-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500 bg-white" />
          </div>

          <SubmitBtn label="Calculate Payoff" />
        </form>
      </ToolCard>

      {result && (
        <div className="space-y-3">
          <div className={`rounded-2xl border-2 p-5 text-center ${result.months >= 360 ? 'border-rose-300 bg-rose-50' : 'border-teal-300 bg-teal-50'}`}>
            <p className="text-xs font-medium text-gray-500 mb-1">Debt-free in</p>
            <p className={`text-3xl font-black ${result.months >= 360 ? 'text-rose-700' : 'text-teal-700'}`}>
              {result.months >= 360 ? '30+ years' : result.months < 12 ? `${result.months} months` : `${Math.floor(result.months/12)}y ${result.months%12}m`}
            </p>
            {result.months < 360 && <p className="text-sm text-teal-600 mt-1">Estimated: <strong>{result.completion}</strong></p>}
          </div>

          <ToolCard>
            <h4 className="text-sm font-semibold text-gray-700 mb-3">Payoff order ({method === 'avalanche' ? 'highest rate first' : 'smallest balance first'})</h4>
            {result.sorted.map((d, i) => (
              <div key={i} className="flex items-center gap-3 py-2 border-b border-gray-100 last:border-0">
                <span className="w-5 h-5 rounded-full bg-teal-600 text-white text-xs font-bold flex items-center justify-center shrink-0">{i+1}</span>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-gray-800 truncate">{d.name}</p>
                  <p className="text-xs text-gray-400">{formatAmount(d.balance)} · {d.rate}% p.a.</p>
                </div>
                <p className="text-xs text-gray-500 shrink-0">{formatAmount(d.minPay)}/mo</p>
              </div>
            ))}
            <div className="mt-3 pt-3 border-t border-gray-100 flex justify-between text-sm">
              <span className="text-gray-600">Total debt</span>
              <span className="font-bold text-gray-900">{formatAmount(result.totalDebt)}</span>
            </div>
            {result.extraAmt > 0 && (
              <div className="flex justify-between text-sm mt-1">
                <span className="text-gray-600">Extra/month</span>
                <span className="font-bold text-teal-700">+{formatAmount(result.extraAmt)}</span>
              </div>
            )}
          </ToolCard>
        </div>
      )}
    </div>
  );
}
