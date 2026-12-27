'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import Dialog from '@/components/Dialog';
import LoadFailed from '@/components/LoadFailed';
import { useFormatAmount } from '@/components/CurrencyContext';
import { getBreakdown, moveBreakdownEntry, startBreakdown } from '@/lib/api';

const POLL_MS = 2000;
const NEW_GROUP = '__new__';
const MAX_GROUP_NAME = 30;

const entriesLabel = (count) => `${count} ${count === 1 ? 'entry' : 'entries'}`;

function MoveSelect({ entry, group, names, onMove, disabled }) {
  const [chosen, setChosen] = useState(group || '');
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');
  const input = useRef(null);
  useEffect(() => { if (naming) input.current?.focus(); }, [naming]);

  if (naming) {
    return (
      <form className="flex gap-2 w-full mt-1" onSubmit={e => { e.preventDefault(); if (name.trim()) { onMove(entry.key, name); setNaming(false); } }}>
        <input ref={input} value={name} onChange={e => setName(e.target.value)} maxLength={MAX_GROUP_NAME} aria-label={`New group for ${entry.text}`}
          placeholder="Group name" className="min-w-0 flex-1 px-2.5 py-1.5 rounded-lg border border-gray-300 text-base sm:text-xs bg-white" />
        <button type="submit" disabled={!name.trim()} className="px-3 py-1.5 rounded-lg bg-teal-600 text-white text-xs font-semibold disabled:opacity-50">Move</button>
        <button type="button" onClick={() => setNaming(false)} className="px-2 py-1.5 text-xs text-gray-600">Cancel</button>
      </form>
    );
  }
  // Saved by a button: arrow keys on a closed list change its value at every step.
  return (
    <>
    <select value={chosen} disabled={disabled} aria-label={`Group for ${entry.text}`}
      onChange={e => { if (e.target.value === NEW_GROUP) setNaming(true); else setChosen(e.target.value); }}
      className="max-w-[8.5rem] min-h-8 px-2 py-1 rounded-lg border border-gray-200 bg-white text-base sm:text-xs text-gray-700 disabled:opacity-60">
      {!group && <option value="" disabled>Choose group</option>}
      {names.map(n => <option key={n} value={n}>{n}</option>)}
      <option value={NEW_GROUP}>New group…</option>
    </select>
    {chosen && chosen !== group && (
      <button type="button" onClick={() => onMove(entry.key, chosen)} disabled={disabled} aria-label={`Move ${entry.text} to ${chosen}`}
        className="min-h-8 px-3 py-1 rounded-lg bg-teal-600 text-white text-xs font-semibold disabled:opacity-50">Move</button>
    )}
    </>
  );
}

function EntryRows({ entries, group, names, onMove, moving }) {
  const formatAmount = useFormatAmount();
  return (
    <ul className="mt-2 divide-y divide-gray-100">
      {entries.map(e => (
        <li key={e.key} className="py-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <span className="min-w-0 flex-1 text-xs text-gray-700 break-words">{e.text}{e.count > 1 && <span className="text-gray-500"> × {e.count}</span>}</span>
          <span className="text-xs font-semibold text-gray-800 tabular-nums whitespace-nowrap">{formatAmount(e.total)}</span>
          {names && <MoveSelect entry={e} group={group} names={names} onMove={onMove} disabled={moving} />}
        </li>
      ))}
    </ul>
  );
}

// The user's own entries light up in turn, so the wait shows what is being read.
function Sorting({ entries }) {
  return (
    <div>
      <p className="text-sm font-medium text-gray-800">Sorting your entries</p>
      <p className="text-xs text-gray-500 mt-0.5">Usually a few seconds. You can close this and come back.</p>
      <ul aria-hidden="true" className="mt-4 space-y-2">
        {entries.slice(0, 5).map((e, i) => (
          <li key={e.key} className="animate-pulse rounded-lg bg-gray-100 px-3 py-2.5 text-xs text-gray-600 truncate" style={{ animationDelay: `${i * 220}ms` }}>{e.text}</li>
        ))}
      </ul>
    </div>
  );
}

/** What one category is made of in a month. @param {{ category: string, title: string, month: string, onClose: () => void }} props */
export default function CategoryInside({ category, title, month, onClose }) {
  const formatAmount = useFormatAmount();
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [news, setNews] = useState('');
  const heading = useRef(null);
  const wasPending = useRef(false);
  const pending = data?.status === 'pending';

  const load = useCallback(() => {
    setFailed(false);
    return getBreakdown(category, month).then(res => setData(res.data)).catch(() => setFailed(true));
  }, [category, month]);

  useEffect(() => { load(); }, [load]);

  // `data` changes on every answer, so this asks again two seconds after each one.
  useEffect(() => {
    if (!pending || failed) return undefined;
    const timer = setTimeout(load, POLL_MS);
    return () => clearTimeout(timer);
  }, [data, pending, failed, load]);

  useEffect(() => {
    if (pending) setNews('Sorting your entries');
    else if (wasPending.current) setNews(data?.status === 'failed' ? 'Sorting did not finish' : 'Your entries are sorted');
    wasPending.current = pending;
  }, [pending, data]);

  const run = async (action) => {
    setBusy(true); setError('');
    try {
      setData((await action()).data);
      // The control that was used is gone now.
      heading.current?.focus();
    } catch (e) {
      setError(e.message || 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const groups = data?.groups || [];
  const unsorted = data?.unsorted;
  const names = groups.map(g => g.name);
  const move = (key, group) => run(() => moveBreakdownEntry({ category, month, key, group }));
  const noneLeft = data?.left === 0;

  return (
    <Dialog onClose={onClose} closeOnBackdrop aria-labelledby="inside-title"
      className="my-auto sm:max-w-lg max-h-[85vh] overflow-y-auto border border-gray-200 backdrop:bg-black/50">
      <div className="p-5">
        <div className="flex items-start justify-between gap-3 mb-4">
          <div className="min-w-0">
            <h2 id="inside-title" ref={heading} tabIndex={-1} className="outline-none text-base font-bold text-gray-900 break-words">Inside {title}</h2>
            {data && <p className="text-xs text-gray-500 mt-0.5 tabular-nums">{formatAmount(data.total)} this month, {entriesLabel(data.count)}</p>}
          </div>
          <button type="button" onClick={onClose} className="shrink-0 px-3 py-1.5 rounded-lg border border-gray-200 text-xs font-medium text-gray-700 hover:bg-gray-50">Close</button>
        </div>

        <p role="status" className="sr-only">{news}</p>

        {failed ? <LoadFailed what="this category" onRetry={load} />
          : !data ? <div className="space-y-3" role="status" aria-label="Loading">{[0, 1, 2].map(i => <div key={i} className="h-10 bg-gray-100 rounded-lg animate-pulse" />)}</div>
          : pending ? <Sorting entries={unsorted.entries} />
          : (
            <>
              {groups.length > 0 && (
                <ul className="space-y-3">
                  {groups.map(g => (
                    <li key={g.name}>
                      <details className="group">
                        <summary className="cursor-pointer list-none rounded-lg focus-visible:outline-2 focus-visible:outline-teal-600">
                          <span className="flex items-baseline justify-between gap-3">
                            <span className="text-sm font-semibold text-gray-800 min-w-0 break-words">{g.name}</span>
                            <span className="text-sm font-bold text-gray-900 tabular-nums whitespace-nowrap">{formatAmount(g.total)}</span>
                          </span>
                          <span className="block w-full bg-gray-100 rounded-full h-1.5 mt-1.5 overflow-hidden">
                            <span className="block h-1.5 rounded-full bg-teal-400" style={{ width: `${data.total > 0 ? (g.total / data.total) * 100 : 0}%` }} />
                          </span>
                          <span className="block text-xs text-gray-500 mt-1">
                            {entriesLabel(g.count)} <span className="text-teal-700 font-medium group-open:hidden">Show</span><span className="text-teal-700 font-medium hidden group-open:inline">Hide</span>
                          </span>
                        </summary>
                        <EntryRows entries={g.entries} group={g.name} names={names} onMove={move} moving={busy} />
                      </details>
                    </li>
                  ))}
                </ul>
              )}

              {unsorted.count > 0 && (
                <div className={groups.length ? 'mt-5 pt-4 border-t border-gray-100' : ''}>
                  {groups.length > 0 && <p className="text-sm font-semibold text-gray-800">Not sorted yet <span className="font-normal text-gray-500 tabular-nums">{formatAmount(unsorted.total)}</span></p>}
                  <EntryRows entries={unsorted.entries} names={groups.length ? names : null} onMove={move} moving={busy} />
                </div>
              )}
              {data.count === 0 && <p className="text-sm text-gray-500 py-4 text-center">No entries in this category this month.</p>}

              {data.status === 'failed' && !error && data.canSort && (
                <p role="alert" className="text-xs text-gray-700 mt-4">The AI did not answer in time. Your entries are unchanged{noneLeft ? '.' : ', so you can try again.'}</p>
              )}
              {error && <p role="alert" className="text-xs text-red-600 mt-4">{error}</p>}

              {data.canSort ? (
                <div className="mt-4 flex flex-wrap items-center gap-3">
                  <button type="button" onClick={() => run(() => startBreakdown({ category, month }))} disabled={busy || noneLeft}
                    className="px-4 py-2 rounded-xl bg-teal-600 text-white text-sm font-semibold hover:bg-teal-700 disabled:opacity-50">
                    {groups.length ? 'Sort the rest' : 'Sort into groups'}
                  </button>
                  <p className="text-xs text-gray-500">
                    {data.limit === null ? 'Uses AI.' : noneLeft ? 'No AI requests left today. They come back tomorrow.' : `Uses AI. ${data.left} of ${data.limit} left today.`}
                  </p>
                </div>
              ) : data.count > 0 && !groups.length && (
                <p className="text-xs text-gray-500 mt-4">Sorting starts at four different descriptions.</p>
              )}
              {groups.length > 0 && <p className="text-xs text-gray-500 mt-4">AI chose the groups, so check them. The app adds up the amounts. Open a group to move an entry.</p>}
            </>
          )}
      </div>
    </Dialog>
  );
}
