'use client';
import { useState, useEffect, useCallback, useRef } from 'react';
import Navbar from '@/components/Navbar';
import AuthGuard from '@/components/AuthGuard';
import LoadFailed from '@/components/LoadFailed';
import MoneyInput from '@/components/MoneyInput';
import Tooltip from '@/components/Tooltip';
import DateTimePicker from '@/components/DateTimePicker';
import { SkeletonLine, SkeletonBox } from '@/components/Skeleton';
import { useFormatAmount } from '@/components/CurrencyContext';
import { getProjects, createProject, updateProject, deleteProject, tagProjectTransactions, getProjectTransactions, untagProjectTransaction } from '@/lib/api';
import { formatDate } from '@/lib/format';
import {
  budgetState, categoryRows, formatDateRange, isEmptyProject, splitProjects,
  validateDateRange, validateNewProject, toPickerDate, toApiDate,
} from '@/lib/projects';

const CARD = 'bg-white dark:bg-slate-900 rounded-2xl border border-gray-200 dark:border-slate-700 shadow-sm';
const INPUT = 'w-full px-3.5 py-2.5 rounded-xl border border-gray-300 dark:border-slate-600 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-teal-500 bg-white dark:bg-slate-800';
const LABEL = 'block text-xs font-medium text-gray-600 dark:text-slate-300 mb-1.5';
const PRIMARY_BTN = 'px-5 py-2.5 rounded-xl bg-teal-600 text-white text-sm font-semibold hover:bg-teal-700 transition-colors disabled:opacity-60 whitespace-nowrap flex items-center justify-center gap-2';
const LINK_BTN = 'text-xs font-semibold text-teal-600 dark:text-teal-400 hover:text-teal-700 disabled:opacity-40';
const SPINNER = 'w-3.5 h-3.5 border-2 border-current border-t-transparent rounded-full animate-spin';

const BUDGET_TONE = {
  ok:   { bar: 'bg-teal-500',  text: 'text-gray-600 dark:text-slate-300' },
  near: { bar: 'bg-amber-500', text: 'text-amber-600' },
  over: { bar: 'bg-rose-500',  text: 'text-rose-600' },
};

function ErrorNote({ children }) {
  return <p className="p-3 rounded-xl bg-red-50 text-red-700 text-sm border border-red-200">{children}</p>;
}

function NewProjectCard({ onCreated }) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: '', budget: 0, startDate: '', endDate: '' });
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const set = (key) => (e) => setForm(f => ({ ...f, [key]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    const { valid, reason, body } = validateNewProject(form);
    if (!valid) { setError(reason); return; }
    setSaving(true);
    setError(null);
    try {
      await createProject(body);
      setForm({ name: '', budget: 0, startDate: '', endDate: '' });
      setOpen(false);
      await onCreated();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className={`${CARD} overflow-hidden mb-6`}>
      <div className="px-5 py-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <h2 className="text-base font-bold text-gray-900 dark:text-slate-100">🧳 New project</h2>
          <Tooltip text="A project groups spending that crosses categories and has a start and an end: a trip, a renovation, a medical episode. Your categories and months stay exactly as they are." align="left" fixed />
        </div>
        <button onClick={() => setOpen(o => !o)} className={`${LINK_BTN} shrink-0`}>
          {open ? 'Cancel' : 'Start one'}
        </button>
      </div>

      {!open ? (
        <p className="px-5 pb-4 -mt-1 text-xs text-gray-500 dark:text-slate-400">
          Track a trip or a renovation end to end, across every category it touches.
        </p>
      ) : (
        <form onSubmit={submit} className="px-5 pb-5 space-y-3">
          <div>
            <label htmlFor="project-name" className={LABEL}>Name</label>
            <input id="project-name" type="text" value={form.name} onChange={set('name')} placeholder="Japan trip" className={INPUT} />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <span className={LABEL}>Starts</span>
              <DateTimePicker dateOnly value={toPickerDate(form.startDate)}
                onChange={(d) => setForm(f => ({ ...f, startDate: toApiDate(d) }))} />
            </div>
            <div>
              <span className={LABEL}>Ends (optional)</span>
              <DateTimePicker dateOnly value={toPickerDate(form.endDate)}
                onChange={(d) => setForm(f => ({ ...f, endDate: toApiDate(d) }))} />
            </div>
          </div>
          <div>
            <label htmlFor="project-budget" className={LABEL}>Budget (optional)</label>
            <MoneyInput id="project-budget" value={form.budget} onChange={budget => setForm(f => ({ ...f, budget }))} placeholder="Leave blank for no budget" className={`${INPUT} tabular-nums`} />
            <p className="mt-1.5 text-xs text-gray-400 dark:text-slate-500">
              Without a budget the project still totals your spending. It just will not judge it.
            </p>
          </div>
          {error && <ErrorNote>{error}</ErrorNote>}
          <button type="submit" disabled={saving} className={`${PRIMARY_BTN} w-full sm:w-auto`}>
            {saving && <span className={SPINNER} />}
            Create project
          </button>
        </form>
      )}
    </div>
  );
}

function BudgetProgress({ state }) {
  const formatAmount = useFormatAmount();
  const tone = BUDGET_TONE[state.tone];

  return (
    <div className="mt-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 mb-1.5">
        <span className="text-xs text-gray-500 dark:text-slate-400">
          Budget <span className="tabular-nums font-semibold">{formatAmount(state.budget)}</span>
        </span>
        <span className={`text-xs font-semibold tabular-nums whitespace-nowrap ${tone.text}`}>
          {state.over
            ? `${formatAmount(Math.abs(state.remaining))} over`
            : `${formatAmount(state.remaining)} left`}
          {' · '}{state.percentUsed}%
        </span>
      </div>
      <div className="w-full bg-gray-100 dark:bg-slate-800 rounded-full h-2 overflow-hidden">
        <div className={`h-2 rounded-full transition-all duration-700 ${tone.bar}`} style={{ width: `${state.barWidth}%` }} />
      </div>
    </div>
  );
}

function CategoryBreakdown({ rows }) {
  const formatAmount = useFormatAmount();
  if (!rows.length) return null;

  return (
    <div className="mt-4 space-y-2.5">
      <p className="text-xs font-semibold text-gray-400 dark:text-slate-500 uppercase tracking-widest">Where it went</p>
      {rows.map(row => (
        <div key={row.category}>
          <div className="flex items-start justify-between gap-3 mb-1">
            <span className="text-sm text-gray-800 dark:text-slate-200 truncate min-w-0 flex-1">{row.category}</span>
            <span className="text-sm font-semibold text-gray-900 dark:text-slate-100 tabular-nums whitespace-nowrap shrink-0">
              {formatAmount(row.total)}
              {row.share !== null && (
                <span className="ml-1.5 text-xs font-normal text-gray-400 dark:text-slate-500">({Math.round(row.share)}%)</span>
              )}
            </span>
          </div>
          <div className="w-full bg-gray-100 dark:bg-slate-800 rounded-full h-1.5 overflow-hidden">
            <div className="h-1.5 rounded-full bg-teal-400 transition-all duration-500" style={{ width: `${row.barWidth}%` }} />
          </div>
        </div>
      ))}
    </div>
  );
}

function TagRangePanel({ projectId, onTag, busy }) {
  const [range, setRange] = useState({ from: '', to: '' });
  const [error, setError] = useState(null);

  const submit = async (e) => {
    e.preventDefault();
    const { valid, reason } = validateDateRange(range);
    if (!valid) { setError(reason); return; }
    setError(null);
    await onTag(range);
  };

  return (
    <form onSubmit={submit} className="mt-4 pt-4 border-t border-gray-100 dark:border-slate-800 space-y-3">
      <div className="flex flex-col sm:flex-row gap-3 sm:items-end">
        <div className="flex-1 min-w-0">
          <span className={LABEL}>From</span>
          <DateTimePicker dateOnly value={toPickerDate(range.from)}
            onChange={(d) => setRange(r => ({ ...r, from: toApiDate(d) }))} />
        </div>
        <div className="flex-1 min-w-0">
          <span className={LABEL}>To</span>
          <DateTimePicker dateOnly value={toPickerDate(range.to)}
            onChange={(d) => setRange(r => ({ ...r, to: toApiDate(d) }))} />
        </div>
        <button type="submit" disabled={busy} className={`${PRIMARY_BTN} w-full sm:w-auto`}>
          {busy && <span className={SPINNER} />}
          Tag range
        </button>
      </div>
      {error && <ErrorNote>{error}</ErrorNote>}
      <p className="text-xs text-gray-400 dark:text-slate-500">
        Transactions in this range join the project. Each one keeps its category and stays in your ledger.
      </p>
    </form>
  );
}

const PAGE_SIZE = 20;

function ProjectTransactions({ project, onRemoved }) {
  const formatAmount = useFormatAmount();
  const [rows, setRows]     = useState(null);
  const [total, setTotal]   = useState(0);
  const [busy, setBusy]     = useState('load'); // 'load', or the id being removed
  const [failed, setFailed] = useState(null);   // { text, tx }, where tx is the entry whose removal failed
  const listRef = useRef(null);

  // Removing an entry shifts the pages, so the next page is counted from what is listed and repeats are dropped.
  const loadMore = useCallback(async (listed) => {
    setBusy('load');
    setFailed(null);
    try {
      const { data } = await getProjectTransactions(project.id, Math.floor(listed.length / PAGE_SIZE) + 1, PAGE_SIZE);
      const ids = new Set(listed.map(t => t.id));
      setRows([...listed, ...data.transactions.filter(t => !ids.has(t.id))]);
      setTotal(data.total);
    } catch {
      setFailed({ text: 'Could not load these transactions.' });
    } finally {
      setBusy(null);
    }
  }, [project.id]);

  useEffect(() => { loadMore([]); }, [loadMore]);

  const remove = async (tx) => {
    setBusy(tx.id);
    setFailed(null);
    try {
      // 404 means it already left the project, on another device or in a try whose answer was lost.
      await untagProjectTransaction(project.id, tx.id).catch(err => { if (err.status !== 404) throw err; });
      setRows(listed => listed.filter(t => t.id !== tx.id));
      setTotal(n => n - 1);
      listRef.current?.focus();
      await onRemoved();
    } catch {
      setFailed({ text: `Could not remove ${tx.description || tx.category} from this project.`, tx });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div ref={listRef} tabIndex={-1} role="group" aria-label={`Transactions in ${project.name}`}
      className="mt-4 pt-4 border-t border-gray-100 dark:border-slate-800 focus:outline-none">
      <p className="text-xs text-gray-500 dark:text-slate-400">
        Remove takes an entry out of this project only. It stays in your transactions and your balance does not change.
      </p>

      {rows?.length > 0 && (
        <ul className="mt-2 divide-y divide-gray-100 dark:divide-slate-800">
          {rows.map(tx => (
            <li key={tx.id} className="py-2.5 flex items-center gap-3">
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-gray-900 dark:text-slate-100 truncate">{tx.description || tx.category}</p>
                <p className="text-xs text-gray-500 dark:text-slate-400">
                  <span className="capitalize">{tx.category}</span> · {formatDate(tx.time, tx.transaction_timezone)}
                </p>
              </div>
              <span className={`text-sm font-semibold tabular-nums whitespace-nowrap ${tx.type === 'income' ? 'text-emerald-600' : 'text-rose-600'}`}>
                {tx.type === 'income' ? '+' : '−'}{formatAmount(tx.amount)}
              </span>
              <button type="button" onClick={() => remove(tx)} disabled={busy !== null}
                aria-label={`Remove ${tx.description || tx.category} from ${project.name}`}
                className="-my-2 -mr-2 px-2 py-3 text-xs font-semibold text-gray-500 dark:text-slate-400 hover:text-gray-700 disabled:opacity-40">
                {busy === tx.id ? 'Removing…' : 'Remove'}
              </button>
            </li>
          ))}
        </ul>
      )}

      {failed && (
        <div role="alert" className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-gray-700 dark:text-slate-300">
          {failed.text}
          <button type="button" onClick={() => (failed.tx ? remove(failed.tx) : loadMore(rows ?? []))} className={LINK_BTN}>Retry</button>
        </div>
      )}

      {busy === 'load' ? (
        <p role="status" className="mt-3 text-xs text-gray-500 dark:text-slate-400">Loading…</p>
      ) : !failed && rows?.length < total && (
        <button type="button" onClick={() => loadMore(rows)} disabled={busy !== null} className={`${LINK_BTN} mt-3`}>
          Load more ({rows.length} of {total})
        </button>
      )}
    </div>
  );
}

function DeleteConfirm({ project, onConfirm, onCancel, busy }) {
  return (
    <div className="mt-4 rounded-xl bg-red-50 border border-red-200 p-3">
      <p className="text-xs text-red-700 mb-3">
        Delete <span className="font-semibold">{project.name}</span>?{' '}
        {project.txCount > 0 ? (
          <>
            The {project.txCount === 1 ? 'transaction' : `${project.txCount} transactions`} tagged to it{' '}
            {project.txCount === 1 ? 'stays' : 'stay'} in your ledger. Only the project grouping is removed.
          </>
        ) : 'Nothing is tagged to it, so no transaction is touched either way.'}
      </p>
      <div className="flex gap-2">
        <button onClick={onCancel} disabled={busy}
          className="flex-1 py-2 rounded-xl border border-gray-300 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50">
          Keep it
        </button>
        <button onClick={onConfirm} disabled={busy}
          className="flex-1 py-2 rounded-xl bg-red-600 text-white text-sm font-semibold hover:bg-red-700 disabled:opacity-50 flex items-center justify-center gap-1.5">
          {busy && <span className={SPINNER} />}
          Delete project
        </button>
      </div>
    </div>
  );
}

function ProjectCard({ project, onChanged }) {
  const formatAmount = useFormatAmount();
  const [panel, setPanel] = useState(null); // 'list' | 'tag' | 'delete'
  const [busy, setBusy] = useState(null);   // the action in flight
  const [error, setError] = useState(null);

  const empty = isEmptyProject(project);
  // A project with nothing tagged has no progress to show, so the bar and the percentage
  // wait until there is spend to measure.
  const budget = empty ? null : budgetState(project);
  const rows = categoryRows(project);
  const dates = formatDateRange(project.startDate, project.endDate);

  const run = async (action, fn) => {
    setBusy(action);
    setError(null);
    try {
      await fn();
      setPanel(null);
      await onChanged();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className={`${CARD} p-5`}>
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
        <div className="min-w-0 flex-1">
          <div className="flex items-center flex-wrap gap-2">
            <h3 className="text-base font-bold text-gray-900 dark:text-slate-100">{project.name}</h3>
            {project.closed && (
              <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-gray-100 dark:bg-slate-800 text-gray-500 dark:text-slate-400 whitespace-nowrap">
                Closed
              </span>
            )}
          </div>
          {dates && <p className="text-xs text-gray-500 dark:text-slate-400 mt-0.5">{dates}</p>}
        </div>
        <div className="text-left sm:text-right min-w-0">
          {empty ? (
            <p className="text-sm text-gray-400 dark:text-slate-500">Nothing tagged yet</p>
          ) : (
            <>
              <p className="text-xl sm:text-2xl font-bold text-gray-900 dark:text-slate-100 tabular-nums whitespace-nowrap">
                {formatAmount(project.spend)}
              </p>
              <p className="text-xs text-gray-400 dark:text-slate-500 tabular-nums">
                {project.txCount === 1 ? '1 transaction' : `${project.txCount} transactions`}
              </p>
            </>
          )}
        </div>
      </div>

      {empty && project.budget > 0 && (
        <p className="mt-3 text-xs text-gray-500 dark:text-slate-400">
          Budget <span className="tabular-nums font-semibold">{formatAmount(project.budget)}</span>, nothing spent against it so far.
        </p>
      )}

      {budget && <BudgetProgress state={budget} />}

      {project.savingsOutflow > 0 && (
        <p className="mt-3 text-xs text-gray-500 dark:text-slate-400">
          Includes{' '}
          <span className="font-semibold tabular-nums text-gray-700 dark:text-slate-200">{formatAmount(project.savingsOutflow)}</span>{' '}
          moved into savings or investments, which is money kept rather than spent.
        </p>
      )}

      <CategoryBreakdown rows={rows} />

      {empty && (
        <p className="mt-4 text-xs text-gray-500 dark:text-slate-400">
          Tag the dates it ran and every transaction inside them joins the project.
        </p>
      )}

      {error && <div className="mt-4"><ErrorNote>{error}</ErrorNote></div>}

      {panel === 'list' && !empty && <ProjectTransactions project={project} onRemoved={onChanged} />}

      {panel === 'tag' && (
        <TagRangePanel
          projectId={project.id}
          busy={busy === 'tag'}
          onTag={(range) => run('tag', () => tagProjectTransactions(project.id, range))}
        />
      )}

      {panel === 'delete' && (
        <DeleteConfirm
          project={project}
          busy={busy === 'delete'}
          onCancel={() => setPanel(null)}
          onConfirm={() => run('delete', () => deleteProject(project.id))}
        />
      )}

      <div className="mt-4 pt-3 border-t border-gray-100 dark:border-slate-800 flex flex-wrap items-center gap-x-4 gap-y-2">
        {!empty && (
          <button onClick={() => setPanel(p => (p === 'list' ? null : 'list'))} aria-expanded={panel === 'list'} className={LINK_BTN}>
            {panel === 'list' ? 'Hide transactions' : 'Show transactions'}
          </button>
        )}
        <button onClick={() => setPanel(p => (p === 'tag' ? null : 'tag'))} className={LINK_BTN}>
          {panel === 'tag' ? 'Cancel' : 'Tag by date range'}
        </button>
        <button
          onClick={() => run('close', () => updateProject(project.id, { closed: !project.closed }))}
          disabled={busy !== null}
          className="text-xs font-semibold text-gray-500 dark:text-slate-400 hover:text-gray-700 disabled:opacity-40"
        >
          {busy === 'close' ? 'Saving…' : project.closed ? 'Reopen project' : 'Close project'}
        </button>
        <button
          onClick={() => setPanel(p => (p === 'delete' ? null : 'delete'))}
          disabled={busy !== null}
          className="text-xs font-semibold text-red-600 hover:text-red-700 disabled:opacity-40 sm:ml-auto"
        >
          Delete
        </button>
      </div>
    </div>
  );
}

function ProjectsSkeleton() {
  return (
    <div className="space-y-4">
      {[0, 1].map(i => (
        <div key={i} className={`${CARD} p-5 animate-pulse`}>
          <div className="flex items-start justify-between gap-3 mb-4">
            <div className="flex-1 space-y-2">
              <SkeletonLine className="h-4 w-32" />
              <SkeletonLine className="h-3 w-40" />
            </div>
            <SkeletonLine className="h-6 w-28" />
          </div>
          <SkeletonBox className="h-2 w-full rounded-full" />
        </div>
      ))}
    </div>
  );
}

function NoProjectsYet() {
  return (
    <div className={`${CARD} p-8 text-center`}>
      <p className="text-sm font-semibold text-gray-800 dark:text-slate-200">No projects yet</p>
      <p className="mt-1.5 text-sm text-gray-500 dark:text-slate-400 max-w-md mx-auto">
        Categories and months cannot see a trip or a renovation whole. Start a project, tag the
        dates it ran, and its spending adds up across every category it touched.
      </p>
    </div>
  );
}

export default function ProjectsPage() {
  const [projects, setProjects] = useState(null);
  const [loading, setLoading]   = useState(true);
  const [failed, setFailed]     = useState(false);
  const [showClosed, setShowClosed] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await getProjects();
      setProjects(res.data?.projects ?? []);
      setFailed(false);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const { open, closed } = splitProjects(projects);

  return (
    <AuthGuard>
      <div className="min-h-screen bg-gray-50 dark:bg-slate-950">
        <Navbar />
        <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 pb-24 md:pb-6">
          <h1 className="text-xl font-bold text-gray-900 dark:text-slate-100 mb-0.5">Projects</h1>
          <p className="text-sm text-gray-500 dark:text-slate-400 mb-6">
            Spending that spans categories and has a start and an end
          </p>

          <NewProjectCard onCreated={load} />

          {loading ? <ProjectsSkeleton /> : failed ? (
            <div className={CARD}><LoadFailed what="your projects" onRetry={load} /></div>
          ) : (
            <div className="space-y-4">
              {!open.length && !closed.length && <NoProjectsYet />}

              {open.map(project => (
                <ProjectCard key={project.id} project={project} onChanged={load} />
              ))}

              {closed.length > 0 && (
                <div>
                  <button
                    onClick={() => setShowClosed(s => !s)}
                    className="text-xs font-semibold text-gray-500 dark:text-slate-400 hover:text-gray-700 text-left"
                  >
                    {showClosed ? 'Hide' : 'Show'} {closed.length} closed{' '}
                    {closed.length === 1 ? 'project' : 'projects'}
                  </button>
                  {showClosed && (
                    <div className="mt-4 space-y-4">
                      {closed.map(project => (
                        <ProjectCard key={project.id} project={project} onChanged={load} />
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </main>
      </div>
    </AuthGuard>
  );
}
