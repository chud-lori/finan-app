'use client';
import { useId } from 'react';
import MoneyInput from '@/components/MoneyInput';
import { useCurrency } from '@/components/CurrencyContext';

export const monthLabel = (ym) => {
  const [y, m] = String(ym).split('-').map(Number);
  if (!y || !m) return ym;
  return new Date(y, m - 1, 1).toLocaleDateString('en-US', { month: 'short', year: '2-digit' });
};

export const monthsFromNow = (months) => {
  const d = new Date();
  d.setMonth(d.getMonth() + Math.ceil(months));
  return d.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
};

export function ProgressBar({ value, max, color = 'teal' }) {
  const pct = max > 0 ? Math.min(Math.round((value / max) * 100), 100) : 0;
  const cls = { teal: 'bg-teal-500', emerald: 'bg-emerald-500', rose: 'bg-rose-500', amber: 'bg-amber-400' };
  return (
    <div className="w-full bg-gray-100 rounded-full h-2 overflow-hidden">
      <div className={`h-2 rounded-full transition-all ${cls[color] ?? cls.teal}`} style={{ width: `${pct}%` }} />
    </div>
  );
}

export function StatRow({ label, value, sub, valueClass = 'text-gray-900' }) {
  return (
    <div className="flex items-center justify-between py-2.5 border-b border-gray-100 last:border-0">
      <div>
        <span className="text-sm text-gray-600">{label}</span>
        {sub && <p className="text-xs text-gray-400 mt-0.5">{sub}</p>}
      </div>
      <span className={`text-sm font-semibold ${valueClass}`}>{value}</span>
    </div>
  );
}

export function AmountInput({ label, value, onChange, placeholder = '0', hint, currency: ownCurrency }) {
  const saved = useCurrency();
  const currency = ownCurrency ?? saved.currency;
  const id = useId();
  return (
    <div>
      {label && <label htmlFor={id} className="block text-sm font-medium text-gray-700 mb-1.5">{label}</label>}
      <div className="relative">
        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 text-sm font-medium pointer-events-none">{currency}</span>
        {/* text-base on mobile: anything under 16px makes iOS zoom the viewport
            on focus, and an installed PWA never zooms back out. */}
        <MoneyInput id={id} currency={currency} value={value} onChange={onChange} placeholder={placeholder} aria-label={label ? undefined : placeholder}
          className="w-full pl-12 pr-3.5 py-2.5 rounded-xl border border-gray-300 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-teal-500 bg-white" />
      </div>
      {hint && <p className="text-xs text-gray-400 mt-1">{hint}</p>}
    </div>
  );
}

export function ToolCard({ children }) {
  return <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-5">{children}</div>;
}

export function SubmitBtn({ loading, label = 'Calculate' }) {
  return (
    <button type="submit" disabled={loading}
      className="w-full py-2.5 rounded-xl bg-teal-600 text-white text-sm font-semibold hover:bg-teal-700 transition-colors disabled:opacity-60 flex items-center justify-center gap-2">
      {loading && <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />}
      {label}
    </button>
  );
}
