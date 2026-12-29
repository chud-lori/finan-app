'use client';
import { useState } from 'react';
import { useCurrency } from '@/components/CurrencyContext';
import { formatCurrency } from '@/lib/format';
import { StatRow, AmountInput, ToolCard, SubmitBtn } from '@/components/planner/ToolParts';

// Annual progressive rates and PTKP per UU HPP (Law 7/2021).
const PPH21_BRACKETS = [
  { max: 60_000_000,   rate: 0.05 },
  { max: 250_000_000,  rate: 0.15 },
  { max: 500_000_000,  rate: 0.25 },
  { max: 5_000_000_000, rate: 0.30 },
  { max: Infinity,     rate: 0.35 },
];
const PTKP = { tk: 54_000_000, k0: 58_500_000, k1: 63_000_000, k2: 67_500_000, k3: 72_000_000 };

// TER (PP 58/2023) drives monthly withholding only; the annual progressive figure decides what is owed.
const TER_CATEGORY = { tk: 'A', k0: 'A', k1: 'B', k2: 'B', k3: 'C' };

export default function TaxTool({ identity }) {
  const { currency, numberFormat } = useCurrency();
  const formatAmount = (amount) => formatCurrency(amount, 'IDR', numberFormat);
  const [gross,    setGross]    = useState(0);
  const [status,   setStatus]   = useState('tk');
  const [result,   setResult]   = useState(null);

  const avgIncome = Math.round(identity?.avgMonthlyIncome ?? 0);

  const handleSubmit = (e) => {
    e.preventDefault();
    const annualGross = gross * 12;
    const ptkp = PTKP[status];
    const jobCost = Math.min(annualGross * 0.05, 6_000_000);
    const pkp = Math.max(annualGross - ptkp - jobCost, 0);

    let tax = 0, prev = 0;
    const details = [];
    for (const { max, rate } of PPH21_BRACKETS) {
      if (pkp <= prev) break;
      const taxable = Math.min(pkp - prev, max - prev);
      const t = Math.round(taxable * rate);
      details.push({ range: `Up to ${formatAmount(max === Infinity ? pkp : max)}`, rate: `${rate * 100}%`, taxable, tax: t });
      tax += t;
      prev = max;
    }

    const monthlyTax = Math.round(tax / 12);
    const effectiveRate = annualGross > 0 ? ((tax / annualGross) * 100).toFixed(2) : 0;
    const takeHome = annualGross - tax;

    setResult({
      annualGross, ptkp, pkp, tax, monthlyTax, effectiveRate, takeHome, details,
      monthlyGross: Math.round(annualGross / 12),
      terCategory: TER_CATEGORY[status],
    });
  };

  const STATUS_OPTIONS = [
    { val: 'tk',  label: 'TK/0 — Single' },
    { val: 'k0',  label: 'K/0 — Married' },
    { val: 'k1',  label: 'K/1 — +1 dependent' },
    { val: 'k2',  label: 'K/2 — +2 dependents' },
    { val: 'k3',  label: 'K/3 — +3 dependents' },
  ];

  return (
    <div className="space-y-4">
      <ToolCard>
        <p className="text-xs text-gray-500 mb-4">
          Estimates PPh 21, the income tax on a salary earned in Indonesia, using the UU HPP 2021 rates. Every amount here is in rupiah. Ask a tax professional for exact figures.
        </p>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            {currency === 'IDR' && avgIncome > 0 && (
              <button type="button" onClick={() => setGross(avgIncome)}
                className="text-xs text-teal-600 hover:text-teal-700 font-medium underline underline-offset-2 mb-2 block">
                Use my average monthly income ({formatAmount(avgIncome)})
              </button>
            )}
            <AmountInput currency="IDR" label="Monthly gross salary (IDR)" value={gross} onChange={setGross} />
          </div>
          <div>
            <label htmlFor="tax-status" className="block text-sm font-medium text-gray-700 mb-1.5">PTKP status</label>
            <select id="tax-status" value={status} onChange={e => setStatus(e.target.value)}
              className="w-full px-3 py-2.5 rounded-xl border border-gray-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500 bg-white">
              {STATUS_OPTIONS.map(o => <option key={o.val} value={o.val}>{o.label}</option>)}
            </select>
          </div>
          <SubmitBtn label="Estimate Tax" />
        </form>
      </ToolCard>

      {result && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="rounded-2xl border border-gray-200 bg-white p-3 text-center">
              <p className="text-xs text-gray-400 mb-1">Gross/yr</p>
              <p className="text-sm font-black text-gray-800">{formatAmount(result.annualGross)}</p>
            </div>
            <div className="rounded-2xl border-2 border-rose-300 bg-rose-50 p-3 text-center">
              <p className="text-xs text-rose-500 mb-1">Annual tax</p>
              <p className="text-sm font-black text-rose-700">{formatAmount(result.tax)}</p>
            </div>
            <div className="rounded-2xl border-2 border-emerald-300 bg-emerald-50 p-3 text-center">
              <p className="text-xs text-emerald-700 mb-1">Monthly tax</p>
              <p className="text-sm font-black text-emerald-700">{formatAmount(result.monthlyTax)}</p>
            </div>
          </div>

          <ToolCard>
            <StatRow label="Annual gross" value={formatAmount(result.annualGross)} />
            <StatRow label="PTKP deduction" value={`−${formatAmount(result.ptkp)}`} />
            <StatRow label="Taxable income (PKP)" value={formatAmount(result.pkp)} />
            <StatRow label="Annual tax" value={formatAmount(result.tax)} valueClass="text-rose-600" />
            <StatRow label="Effective rate" value={`${result.effectiveRate}%`} />
            <StatRow label="Take-home / yr" value={formatAmount(result.takeHome)} valueClass="text-emerald-600" />
          </ToolCard>

          {result.details.filter(d => d.taxable > 0).length > 0 && (
            <ToolCard>
              <h4 className="text-sm font-semibold text-gray-700 mb-3">Tax bracket breakdown</h4>
              {result.details.filter(d => d.taxable > 0).map((d, i) => (
                <div key={i} className="py-2 border-b border-gray-100 last:border-0">
                  <div className="flex justify-between text-xs mb-1">
                    <span className="text-gray-600">{d.rate} on {formatAmount(d.taxable)}</span>
                    <span className="font-semibold text-gray-800">{formatAmount(d.tax)}</span>
                  </div>
                </div>
              ))}
            </ToolCard>
          )}

          <ToolCard>
            <div className="flex items-center justify-between mb-2 gap-2">
              <h4 className="text-sm font-semibold text-gray-700">How your employer actually withholds it (TER)</h4>
              <span className="text-xs font-bold text-teal-700 bg-teal-50 border border-teal-200 rounded-full px-2 py-0.5 shrink-0">
                Category {result.terCategory}
              </span>
            </div>
            <p className="text-xs text-gray-500 leading-relaxed">
              Since January 2024 (PP 58/2023) employers do not run the progressive calculation every month.
              For January–November they apply a single <strong>average effective rate (TER)</strong> looked up from the
              official table by TER category and monthly gross — your PTKP status ({STATUS_OPTIONS.find(o => o.val === status)?.label}) puts you in
              category {result.terCategory}, at a monthly gross of {formatAmount(result.monthlyGross)}.
              In <strong>December</strong> the employer reconciles the year against the progressive brackets above, so
              December&apos;s deduction is usually much larger or smaller than the other eleven.
            </p>
            <div className="mt-3">
              <StatRow label="Annual liability (progressive)" value={formatAmount(result.tax)}
                sub="What December reconciles to — the figure that matters" valueClass="text-rose-600" />
              <StatRow label="Average per month" value={formatAmount(result.monthlyTax)}
                sub="Annual ÷ 12 — your real Jan–Nov TER deduction will differ" />
            </div>
          </ToolCard>

          <div className="rounded-xl bg-amber-50 border border-amber-200 p-3">
            <p className="text-xs text-amber-700">
              This estimate uses the standard 5% job-cost deduction (max Rp 6 jt/yr) and the UU HPP progressive rates
              (5% / 15% / 25% / 30% / 35% at Rp 60 jt / 250 jt / 500 jt / 5 M), current for 2026.
              It does not model TER month-by-month, BPJS contributions, or other allowances — actual withholding will differ.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
