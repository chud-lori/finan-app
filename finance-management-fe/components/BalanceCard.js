'use client';
import { useState } from 'react';
import MoneyInput from '@/components/MoneyInput';
import Tooltip from '@/components/Tooltip';
import { useCurrency } from '@/components/CurrencyContext';
import { useToast } from '@/components/ToastContext';
import { setBalance } from '@/lib/api';
import { toCents } from '@/lib/format';

export default function BalanceCard({ balance, checking, onCheck, onSaved }) {
  const { formatAmount } = useCurrency();
  const toast = useToast();
  const [actual, setActual] = useState(null); // null while the field is empty
  const [saving, setSaving] = useState(false);

  const difference = actual === null ? 0 : toCents(actual - balance);

  const close = () => {
    setActual(null);
    onCheck(false);
  };

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await setBalance(actual);
      await onSaved();
      toast('Balance updated');
      close();
    } catch (err) {
      toast(err.message || 'Failed to update balance', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className={`${checking ? 'col-span-2 sm:col-span-1' : ''} bg-white rounded-2xl border border-gray-200 shadow-sm p-4 sm:p-5`}>
      <div className="flex items-center justify-between mb-2 sm:mb-3">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="text-xs sm:text-sm text-gray-500 truncate">Balance</span>
          <Tooltip text="What you have now: your starting balance plus all income minus all expenses recorded. Not limited to this month." fixed />
        </div>
        {!checking && (
          <button type="button" onClick={() => onCheck(true)} aria-label="Correct your balance" title="Correct your balance" className="relative p-4 -m-4 text-gray-400 hover:text-teal-600 transition-colors">
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
            </svg>
          </button>
        )}
      </div>
      <div className="text-lg sm:text-xl font-bold text-gray-900 tabular-nums">{formatAmount(balance)}</div>

      {checking && (
        <form onSubmit={save} onKeyDown={e => { if (e.key === 'Escape') close(); }} className="mt-3 space-y-2">
          <label htmlFor="actual-balance" className="block text-xs text-gray-500">How much do you have right now?</label>
          <MoneyInput
            id="actual-balance"
            aria-describedby="actual-balance-help"
            autoFocus
            value={actual}
            onChange={(amount, text) => setActual(text ? amount : null)}
            placeholder="0"
            className="w-full text-base sm:text-sm border border-gray-200 rounded-lg px-2 py-1.5 focus:outline-none focus:ring-2 focus:ring-teal-500"
          />
          <p id="actual-balance-help" className="text-xs text-gray-500 leading-relaxed">
            Only for money you had before Finan, or a gap you can&apos;t explain. If you forgot an entry, add it instead.
          </p>
          {actual !== null && (
            <p className="text-xs text-gray-500">
              {difference === 0
                ? 'This matches what is recorded.'
                : `${formatAmount(Math.abs(difference))} ${difference > 0 ? 'more' : 'less'} than recorded. This does not count as income or spending.`}
            </p>
          )}
          <div className="flex items-center gap-2">
            <button type="submit" disabled={saving || difference === 0} className="px-2.5 py-1.5 rounded-lg bg-teal-600 text-white text-xs font-semibold hover:bg-teal-700 disabled:opacity-50">
              {saving ? 'Saving…' : 'Update balance'}
            </button>
            <button type="button" onClick={close} className="px-2.5 py-1.5 rounded-lg text-gray-500 text-xs hover:bg-gray-100">Cancel</button>
          </div>
        </form>
      )}
    </div>
  );
}
