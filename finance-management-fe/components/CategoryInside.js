'use client';
import { useCallback, useEffect, useState } from 'react';
import Dialog from '@/components/Dialog';
import LoadFailed from '@/components/LoadFailed';
import { useFormatAmount } from '@/components/CurrencyContext';
import { getTransactions } from '@/lib/api';
import { entriesLabel } from '@/lib/askAnswer';
import { groupEntries } from '@/lib/categoryEntries';
import { toCents } from '@/lib/format';

/** What one category is made of in a month. @param {{ category: string, title: string, month: string, onClose: () => void }} props */
export default function CategoryInside({ category, title, month, onClose }) {
  const formatAmount = useFormatAmount();
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(() => {
    setFailed(false);
    return getTransactions({ month, category, type: 'expense', sortBy: 'amount', order: 'desc', limit: 100 })
      .then(res => setData(res.data)).catch(() => setFailed(true));
  }, [category, month]);

  useEffect(() => { load(); }, [load]);

  const entries = data?.transactions ?? [];
  const complete = entries.length === data?.total;

  return (
    <Dialog onClose={onClose} closeOnBackdrop aria-labelledby="inside-title"
      className="my-auto sm:max-w-lg max-h-[85vh] overflow-y-auto border border-gray-200 backdrop:bg-black/50">
      <div className="p-5">
        <div className="flex items-start justify-between gap-3 mb-4">
          <div className="min-w-0">
            <h2 id="inside-title" className="text-base font-bold text-gray-900 break-words">Inside {title}</h2>
            {data && (
              <p className="text-xs text-gray-500 mt-0.5 tabular-nums">
                {complete
                  ? `${formatAmount(toCents(entries.reduce((sum, e) => sum + e.amount, 0)))} this month, ${entriesLabel(entries.length)}`
                  : `The ${entries.length} biggest of ${data.total} entries this month`}
              </p>
            )}
          </div>
          <button type="button" onClick={onClose} className="shrink-0 px-3 py-1.5 rounded-lg border border-gray-200 text-xs font-medium text-gray-700 hover:bg-gray-50">Close</button>
        </div>

        {failed ? <LoadFailed what="this category" onRetry={load} />
          : !data ? <div className="space-y-3" role="status" aria-label="Loading">{[0, 1, 2].map(i => <div key={i} className="h-10 bg-gray-100 rounded-lg animate-pulse" />)}</div>
          : entries.length === 0 ? <p className="text-sm text-gray-500 py-4 text-center">No entries in this category this month.</p>
          : (
            <ul className="divide-y divide-gray-100">
              {groupEntries(entries, complete).map((row, i) => (
                <li key={i} className="py-2 flex items-center justify-between gap-3">
                  <span className="min-w-0 flex-1 text-sm text-gray-700 break-words">{row.text}{row.count > 1 && <span className="text-gray-500"> × {row.count}</span>}</span>
                  <span className="text-sm font-semibold text-gray-800 tabular-nums whitespace-nowrap">{formatAmount(row.total)}</span>
                </li>
              ))}
            </ul>
          )}
      </div>
    </Dialog>
  );
}
