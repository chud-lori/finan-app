'use client';
import { useEffect, useState, useCallback, useRef } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import Navbar from '@/components/Navbar';
import AuthGuard from '@/components/AuthGuard';
import { getTransactions, deleteTransaction, getActiveMonths, setBudget, updateTransaction, getCategories, getProjects, tagProjectTransactions, untagProjectTransaction } from '@/lib/api';
import { setAddPrefill } from '@/lib/addPrefill';
import { dailyAllowance } from '@/lib/dailyAllowance';
import { amountToInput, formatDate, hasCents, toTitleCase } from '@/lib/format';
import { useFormatAmount, useCurrency } from '@/components/CurrencyContext';
import { SkeletonStatCards, SkeletonTableRows, SkeletonLine } from '@/components/Skeleton';
import Tooltip from '@/components/Tooltip';
import BalanceCard from '@/components/BalanceCard';
import MoneyInput from '@/components/MoneyInput';
import ProjectField from '@/components/ProjectField';
import { useToast } from '@/components/ToastContext';
import ConfirmModal from '@/components/ConfirmModal';
import useEscape from '@/components/useEscape';
import SwipeToDelete from '@/components/SwipeToDelete';
import BannerSlot from '@/components/BannerSlot';
import LoadFailed from '@/components/LoadFailed';

const MONTH_LABELS = ['', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const LIMIT = 20;

function toYM(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

function ymLabel(ym) {
  const [y, m] = ym.split('-');
  return `${MONTH_LABELS[parseInt(m, 10)]} ${y}`;
}

// Gapless: every month between the earliest with data and today, not just active ones.
function buildMonthOptions(activeMonths) {
  const now = new Date();
  const currentYM = toYM(now);

  if (!activeMonths?.length) {
    return [{ value: currentYM, label: ymLabel(currentYM), hasData: false }];
  }

  const earliest = activeMonths[0]; // already sorted asc from backend
  const [ey, em] = earliest.split('-').map(Number);

  const options = [];
  let y = now.getFullYear(), m = now.getMonth() + 1;

  while (true) {
    const ym = `${y}-${String(m).padStart(2, '0')}`;
    options.push({ value: ym, label: ymLabel(ym), hasData: activeMonths.includes(ym) });
    if (y === ey && m === em) break;
    m--;
    if (m === 0) { m = 12; y--; }
    if (y < 2000) break;
  }

  return options;
}

function MonthPicker({ value, options, onChange }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const buttonRef = useRef(null);
  const listRef = useRef(null);

  useEscape(open, () => setOpen(false), buttonRef);

  useEffect(() => {
    if (!open) return;
    const handler = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open]);

  useEffect(() => {
    if (!open || !listRef.current) return;
    const selected = listRef.current.querySelector('[data-selected="true"]');
    if (selected) selected.scrollIntoView({ block: 'nearest' });
  }, [open]);

  const selected = options.find(o => o.value === value) || options[0];

  return (
    <div className="relative" ref={ref}>
      <button
        ref={buttonRef}
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(v => !v)}
        className={`flex items-center gap-2 px-3 py-1.5 rounded-xl border text-sm font-medium transition-all focus:outline-none focus:ring-2 focus:ring-teal-500 ${
          open ? 'border-teal-400 bg-teal-50 text-teal-700' : 'border-gray-200 bg-white text-gray-700 hover:border-gray-300'
        }`}
      >
        <svg className="w-3.5 h-3.5 text-gray-400 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
            d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
        </svg>
        <span>{selected?.label ?? '—'}</span>
        <svg className={`w-3.5 h-3.5 text-gray-400 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      {open && (
        <div className="absolute left-0 z-50 mt-1.5 w-44 bg-white rounded-2xl border border-gray-200 shadow-lg overflow-hidden">
          <div ref={listRef} className="max-h-64 overflow-y-auto py-1">
            {options.map((o) => {
              const isSelected = o.value === value;
              return (
                <button
                  key={o.value}
                  data-selected={isSelected}
                  type="button"
                  onClick={() => { onChange(o.value); setOpen(false); }}
                  className={`w-full flex items-center justify-between px-3.5 py-2 text-sm transition-colors ${
                    isSelected
                      ? 'bg-teal-50 text-teal-700 font-semibold'
                      : o.hasData
                        ? 'text-gray-800 hover:bg-gray-50'
                        : 'text-gray-400 hover:bg-gray-50'
                  }`}
                >
                  <span>{o.label}</span>
                  {isSelected && (
                    <svg className="w-3.5 h-3.5 text-teal-600 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
                    </svg>
                  )}
                  {!isSelected && o.hasData && (
                    <span className="w-1.5 h-1.5 rounded-full bg-teal-400 shrink-0" />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

function SortButton({ field, label, current, order, onClick }) {
  const active = current === field;
  return (
    <button
      onClick={() => onClick(field)}
      className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-all border ${
        active
          ? 'bg-teal-50 border-teal-200 text-teal-700'
          : 'bg-white border-gray-200 text-gray-500 hover:border-gray-300 hover:text-gray-700'
      }`}
    >
      {label}
      <span className={`transition-transform ${active ? 'opacity-100' : 'opacity-30'}`}>
        {active && order === 'asc' ? '↑' : '↓'}
      </span>
    </button>
  );
}

function Pagination({ page, totalPages, total, limit, onPage }) {
  if (totalPages <= 1) return null;

  const start = (page - 1) * limit + 1;
  const end   = Math.min(page * limit, total);

  const pages = new Set([1, totalPages, page, page - 1, page + 1].filter(p => p >= 1 && p <= totalPages));
  const sorted = [...pages].sort((a, b) => a - b);
  const withGaps = [];
  for (let i = 0; i < sorted.length; i++) {
    if (i > 0 && sorted[i] - sorted[i - 1] > 1) withGaps.push('…');
    withGaps.push(sorted[i]);
  }

  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-3 border-t border-gray-100">
      <p className="text-xs text-gray-400">
        Showing {start}–{end} of {total} transactions
      </p>
      <div className="flex items-center gap-1">
        <button
          onClick={() => onPage(page - 1)}
          disabled={page === 1}
          className="px-2.5 py-1.5 rounded-lg border border-gray-200 text-xs text-gray-600 hover:bg-gray-50 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
        >
          ‹ Prev
        </button>
        {withGaps.map((p, i) =>
          p === '…' ? (
            <span key={`gap-${i}`} className="px-1.5 text-gray-400 text-xs">…</span>
          ) : (
            <button
              key={p}
              aria-current={p === page ? 'page' : undefined}
              onClick={() => onPage(p)}
              className={`w-8 h-8 rounded-lg border text-xs font-medium transition-colors ${
                p === page
                  ? 'bg-teal-600 border-teal-600 text-white'
                  : 'border-gray-200 text-gray-600 hover:bg-gray-50'
              }`}
            >
              {p}
            </button>
          )
        )}
        <button
          onClick={() => onPage(page + 1)}
          disabled={page === totalPages}
          className="px-2.5 py-1.5 rounded-lg border border-gray-200 text-xs text-gray-600 hover:bg-gray-50 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
        >
          Next ›
        </button>
      </div>
    </div>
  );
}

export default function DashboardPage() {
  const router = useRouter();
  const [data, setData]       = useState({ transactions: [], balance: { amount: 0 }, total: 0, page: 1, totalPages: 1 });
  const [loading, setLoading] = useState(true);
  const [error, setError]     = useState('');
  const [deleting, setDeleting] = useState(null);
  const [toDelete, setToDelete] = useState(null);

  const [month, setMonth] = useState(() => {
    const n = new Date();
    return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}`;
  });
  const [search, setSearch]         = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('all'); // 'all' | 'income' | 'expense'
  const [sortBy, setSortBy]   = useState('time');
  const [order, setOrder]     = useState('desc');
  const [page, setPage]       = useState(1);

  const [checkingBalance, setCheckingBalance] = useState(false);
  const [activeMonths, setActiveMonths] = useState(null); // null until known
  const [monthsFailed, setMonthsFailed] = useState(false);
  const [categories,   setCategories]   = useState([]);
  const [editingId,    setEditingId]     = useState(null);
  const [editValues,   setEditValues]    = useState({ description: '', category: '', amount: 0 });
  const [editSaving,   setEditSaving]    = useState(false);
  const [projects,     setProjects]      = useState(null); // null until an edit form asks for them
  const [projectsFailed, setProjectsFailed] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const cat = params.get('category');
    const mo  = params.get('month');
    const ty  = params.get('type');
    if (cat) setCategoryFilter(decodeURIComponent(cat));
    if (mo && /^\d{4}-\d{2}$/.test(mo)) setMonth(mo);
    if (ty === 'income' || ty === 'expense') setTypeFilter(ty);
  }, []);

  const loadLists = useCallback(() => {
    getActiveMonths()
      .then(res => { setActiveMonths(res.data?.months ?? []); setMonthsFailed(false); })
      .catch(() => setMonthsFailed(true));
    getCategories()
      .then(res => setCategories(res.data?.categories ?? []))
      .catch(() => {});
  }, []);

  useEffect(() => { loadLists(); }, [loadLists]);

  // datetime-local wants the transaction's OWN timezone — the browser's would silently shift it.
  const toLocalInput = (iso, tz) => {
    if (!iso) return '';
    try {
      const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: tz || undefined, year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', hour12: false,
      }).formatToParts(new Date(iso)).reduce((a, p) => ({ ...a, [p.type]: p.value }), {});
      return `${parts.year}-${parts.month}-${parts.day}T${parts.hour === '24' ? '00' : parts.hour}:${parts.minute}`;
    } catch {
      return '';
    }
  };

  const repeat = (t) => {
    setAddPrefill({ type: t.type, description: t.description, category: t.category, amount: t.amount });
    router.push('/add');
  };

  const loadProjects = () => {
    setProjectsFailed(false);
    getProjects()
      .then(res => setProjects(res.data?.projects ?? []))
      .catch(() => setProjectsFailed(true));
  };

  const startEdit = (t) => {
    loadProjects();
    setEditingId(t.id || t._id);
    setEditValues({
      id:          t.id || t._id,
      description: t.description,
      category:    t.category,
      amount:      t.amount,
      time:        toLocalInput(t.time, t.transaction_timezone),
      project:     t.project ?? '',
    });
  };

  const cancelEdit = () => { setEditingId(null); };

  const patchRow = (id, change) => setData(prev => ({
    ...prev,
    transactions: prev.transactions.map(t => ((t.id || t._id) === id ? { ...t, ...change } : t)),
  }));

  const moveToProject = async (id, from, to) => {
    if (to) {
      const res = await tagProjectTransactions(to, { transactionIds: [id] });
      if (!res.data?.tagged) throw new Error('Transaction not found');
    } else {
      await untagProjectTransaction(from, id);
    }
    patchRow(id, { project: to || null });
  };

  const saveEdit = async (id) => {
    const original = data?.transactions?.find(t => (t.id || t._id) === id);
    const amount   = editValues.amount;
    if (!amount) {
      toast('Enter a valid amount', 'error');
      return;
    }
    if (!editValues.description?.trim()) {
      toast('Description cannot be empty', 'error');
      return;
    }
    const amountChanged = original && Number(original.amount) !== amount;
    const timeChanged   = original && editValues.time &&
      editValues.time !== toLocalInput(original.time, original.transaction_timezone);

    const patch = { description: editValues.description, category: editValues.category, amount };
    if (timeChanged) patch.time = `${editValues.time.replace('T', ' ')}:00`;

    const projectChanged = editValues.project !== (original?.project ?? '');
    const entryChanged   = amountChanged || timeChanged ||
      original?.description !== patch.description || original?.category !== patch.category;

    let projectSaved = false;
    setEditSaving(true);
    try {
      // The project goes first: it moves no figures, so if it fails no other edit has been sent.
      if (projectChanged) {
        await moveToProject(id, original?.project, editValues.project);
        projectSaved = true;
      }
      if (entryChanged || !projectChanged) await updateTransaction(id, patch);
      setEditingId(open => (open === id ? null : open));
      toast('Transaction updated', 'success');
      // Refetch: patching locally leaves the summary cards and ordering stale.
      if (amountChanged || timeChanged || original?.category !== patch.category) {
        load();
      } else {
        patchRow(id, { description: patch.description });
      }
    } catch (err) {
      const reason = err.message || 'Failed to update transaction';
      if (projectChanged && !projectSaved) {
        // The change may have reached the server, or another device made one, so read the entry again before the next try.
        const saved = (await load())?.find(t => (t.id || t._id) === id);
        const moved = !editValues.project && err.status === 404;
        if (moved && saved) setEditValues(v => (v.id === id ? { ...v, project: saved.project ?? '' } : v));
        toast(moved ? 'This entry is no longer in that project. Check its project and save again. No other edit was saved.'
          : 'Could not confirm the project change. No other edit was saved. Try again.', 'error', 7000);
      } else {
        toast(projectSaved ? `The project is saved, but your other edits are not. ${reason}` : reason, 'error');
      }
    } finally {
      setEditSaving(false);
    }
  };

  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [allMonths, setAllMonths] = useState(true);
  const searchingAll = allMonths && debouncedSearch.trim() !== '';
  const latestLoad = useRef(0);
  const searchTimer = useRef(null);
  const handleSearchChange = (val) => {
    setSearch(val);
    clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(() => {
      setDebouncedSearch(val);
      setPage(1);
    }, 350);
  };

  const monthOptions = buildMonthOptions(activeMonths);

  const load = useCallback(async () => {
    // A search over every month can answer after the narrower one that replaced it.
    const thisLoad = ++latestLoad.current;
    setLoading(true);
    setError('');
    try {
      const res = await getTransactions({
        month,
        search: debouncedSearch,
        scope: searchingAll ? 'all' : undefined,
        sortBy,
        order,
        page,
        limit: LIMIT,
        category: categoryFilter || undefined,
        type: typeFilter === 'all' ? undefined : typeFilter,
      });
      if (thisLoad === latestLoad.current) setData({ ...res.data, month });
      return res.data?.transactions;
    } catch (err) {
      if (thisLoad === latestLoad.current) setError(err.message);
    } finally {
      if (thisLoad === latestLoad.current) setLoading(false);
    }
  }, [month, debouncedSearch, searchingAll, sortBy, order, page, categoryFilter, typeFilter]);

  useEffect(() => { load(); }, [load]);

  const handleSort = (field) => {
    if (sortBy === field) {
      setOrder(o => o === 'desc' ? 'asc' : 'desc');
    } else {
      setSortBy(field);
      setOrder('desc');
    }
    setPage(1);
  };

  const handleMonthChange = (val) => { setMonth(val); setPage(1); };

  const handleDelete = async () => {
    const id = toDelete.id || toDelete._id;
    setToDelete(null);
    setDeleting(id);
    try {
      await deleteTransaction(id);
      setEditingId(open => (open === id ? null : open));
      toast('Transaction deleted', 'info');
      await load();
    } catch (err) {
      toast(err.message || 'Failed to delete transaction', 'error');
    } finally {
      setDeleting(null);
    }
  };

  const toast = useToast();
  const formatAmount = useFormatAmount();
  const { currency } = useCurrency();
  const txns    = data.transactions || [];
  const income  = data.monthlyIncome  ?? 0;
  const expense = data.monthlyExpense ?? 0;
  const budget  = data.monthlyBudget  ?? 0;
  // The month the figures came from, which trails the picker while a new month loads.
  const perDay  = dailyAllowance({ budget, expense, month: data.month, cents: hasCents(currency) });

  return (
    <AuthGuard>
      <div className="min-h-screen bg-gray-50">
        <Navbar />
        <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 pb-24 md:pb-6">
          <h1 className="sr-only">Dashboard</h1>

          <BannerSlot />

          {/* Stats */}
          {loading && !data.transactions.length ? <SkeletonStatCards /> : error ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 sm:gap-4 mb-6">
              <StatCard label="Balance" value="—" />
              <StatCard label="Income this month" value="—" />
              <div className="col-span-2 sm:col-span-1"><StatCard label="Budget" value="—" /></div>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 sm:gap-4 mb-6">
              <BalanceCard balance={data.balance?.amount ?? 0} checking={checkingBalance} onCheck={setCheckingBalance} onSaved={load} />
              <StatCard label="Income this month" value={formatAmount(income)}
                tip="Total income transactions recorded in the selected month." />
              <BudgetCard expense={expense} budget={budget} perDay={perDay} month={month} onSaved={load} />
            </div>
          )}

          {/* Shortcuts to the pages the bottom bar has no room for. Hidden at md, where the desktop nav carries them. */}
          <div className="md:hidden grid grid-cols-2 gap-3 mb-6">
            <Link href="/projects"
              className="flex items-center gap-2.5 p-3 bg-white dark:bg-slate-900 rounded-2xl border border-gray-200 dark:border-slate-700 shadow-sm active:bg-gray-50 dark:active:bg-slate-800 transition-colors">
              <span className="w-9 h-9 rounded-xl bg-teal-50 dark:bg-teal-950/40 flex items-center justify-center shrink-0">
                <svg className="w-5 h-5 text-teal-600 dark:text-teal-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                    d="M21 13.255A23.931 23.931 0 0112 15c-3.183 0-6.22-.62-8.995-1.745M16 6V5a2 2 0 00-2-2h-4a2 2 0 00-2 2v1m4 6h.01M5 20h14a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
                </svg>
              </span>
              <p className="text-sm font-semibold text-gray-900 dark:text-slate-100">Projects</p>
            </Link>
            <Link href="/recommendation"
              className="flex items-center gap-2.5 p-3 bg-white dark:bg-slate-900 rounded-2xl border border-gray-200 dark:border-slate-700 shadow-sm active:bg-gray-50 dark:active:bg-slate-800 transition-colors">
              <span className="w-9 h-9 rounded-xl bg-teal-50 dark:bg-teal-950/40 flex items-center justify-center shrink-0">
                <svg className="w-5 h-5 text-teal-600 dark:text-teal-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                    d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" />
                </svg>
              </span>
              <p className="text-sm font-semibold text-gray-900 dark:text-slate-100">Planner</p>
            </Link>
          </div>

          {/* Table card */}
          <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">

            {/* Header row */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-4 border-b border-gray-100">
              <h2 className="font-semibold text-gray-900 shrink-0">Transactions</h2>
              <div className="flex items-center gap-2">
                <MonthPicker
                  value={month}
                  options={monthOptions}
                  onChange={handleMonthChange}
                />
                <Link
                  href="/add"
                  aria-label="Add"
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-sm font-semibold transition-colors shrink-0"
                >
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M12 4v16m8-8H4" />
                  </svg>
                  <span className="hidden sm:inline">Add</span>
                </Link>
              </div>
            </div>

            {monthsFailed && !error && (
              <div role="alert" className="flex items-center justify-between gap-3 px-5 py-2 border-b border-gray-100">
                <p className="text-sm text-gray-700">Could not load your past months.</p>
                <button type="button" onClick={loadLists} className="px-3 py-2 text-sm font-semibold text-teal-700 hover:text-teal-800">Retry</button>
              </div>
            )}

            {/* Active category filter badge */}
            {categoryFilter && (
              <div className="flex items-center gap-2 px-5 py-2 border-b border-gray-100 bg-teal-50">
                <span className="text-xs text-teal-600 font-medium">Filtered by category:</span>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold bg-teal-100 text-teal-700">
                  {toTitleCase(categoryFilter)}
                  <button
                    onClick={() => { setCategoryFilter(''); setPage(1); }}
                    className="ml-0.5 text-teal-600 hover:text-teal-700"
                    aria-label="Clear filter"
                    title="Clear filter"
                  >✕</button>
                </span>
              </div>
            )}

            {/* Search + sort toolbar */}
            <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-3 px-5 py-3 border-b border-gray-100 bg-gray-50">
              {/* Search */}
              <div className="flex items-center gap-2 flex-1 min-w-0 sm:min-w-64 sm:max-w-md">
                <div className="relative flex-1 min-w-0 max-w-xs">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 text-sm">🔍</span>
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => handleSearchChange(e.target.value)}
                    aria-label="Search description"
                    placeholder="Search description…"
                    className="w-full pl-8 pr-3 py-1.5 text-base sm:text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500 bg-white"
                  />
                  {search && (
                    <button
                      onClick={() => handleSearchChange('')}
                      aria-label="Clear search"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 text-xs"
                    >
                      ✕
                    </button>
                  )}
                </div>
                {search.trim() && (
                  <button
                    type="button"
                    aria-pressed={allMonths}
                    onClick={() => { setAllMonths(on => !on); setPage(1); }}
                    className={`shrink-0 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors ${
                      allMonths ? 'bg-teal-50 border-teal-300 text-teal-700' : 'bg-white border-gray-200 text-gray-500 hover:text-gray-700'
                    }`}
                  >
                    All months
                  </button>
                )}
              </div>

              {/* Type filter */}
              <div className="flex items-center gap-1 p-1 bg-gray-100 rounded-xl shrink-0">
                {['all', 'income', 'expense'].map(f => (
                  <button
                    key={f}
                    onClick={() => { setTypeFilter(f); setPage(1); }}
                    className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-all capitalize ${
                      typeFilter === f ? 'bg-white text-teal-700 shadow-sm' : 'text-gray-400 hover:text-gray-600'
                    }`}
                  >
                    {f}
                  </button>
                ))}
              </div>

              {/* Sort */}
              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                <span className="text-xs text-gray-400 mr-0.5">Sort:</span>
                <SortButton field="time"        label="Date"        current={sortBy} order={order} onClick={handleSort} />
                <SortButton field="amount"      label="Amount"      current={sortBy} order={order} onClick={handleSort} />
                <SortButton field="description" label="Description" current={sortBy} order={order} onClick={handleSort} />
              </div>
            </div>

            {loading ? (
              <SkeletonTableRows rows={LIMIT} />
            ) : error ? (
              <LoadFailed onRetry={() => { load(); loadLists(); }} />
            ) : txns.length === 0 ? (
              <div className="text-center py-16 px-4 text-gray-400">
                {search ? (
                  <>
                    <div className="text-4xl mb-3">🔍</div>
                    <p className="text-sm">No results for &ldquo;{search}&rdquo;{searchingAll ? '' : ' in this month'}</p>
                  </>
                ) : activeMonths?.length === 0 ? (
                  <>
                    <div className="text-5xl mb-4">👋</div>
                    <p className="font-semibold text-gray-700 text-base mb-1">Welcome to Finan App!</p>
                    <p className="text-sm text-gray-400 mb-6 max-w-xs mx-auto">
                      Start by adding your first transaction — income or expense. Your dashboard will come to life from there.
                    </p>
                    <Link
                      href="/add"
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-sm font-semibold transition-colors"
                    >
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M12 4v16m8-8H4" />
                      </svg>
                      Add your first transaction
                    </Link>
                    <button
                      type="button"
                      onClick={() => setCheckingBalance(true)}
                      className="block mx-auto mt-3 px-5 py-2 text-sm font-semibold text-teal-700 hover:underline"
                    >
                      Set your starting balance
                    </button>
                  </>
                ) : (
                  <>
                    <div className="text-4xl mb-3">📭</div>
                    <p className="text-sm">No transactions for this month</p>
                  </>
                )}
              </div>
            ) : (
              <>
              {/* ── Mobile card list (hidden on sm+) ── */}
              <div className="sm:hidden divide-y divide-gray-100">
                {txns.map((t) => {
                  const tid = t.id || t._id;
                  const isEditing = editingId === tid;
                  if (isEditing) {
                    // Keep 16px: iOS Safari auto-zooms the viewport on a focused input under 16px.
                    return (
                      <div key={tid} className="px-4 py-3 bg-teal-50 space-y-2">
                        <input
                          autoFocus
                          value={editValues.description}
                          onChange={e => setEditValues(v => ({ ...v, description: e.target.value }))}
                          aria-label="Description"
                          placeholder="Description"
                          className="w-full text-base border border-teal-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-teal-500"
                        />
                        {/* min-w-0 on both children: form controls have an intrinsic
                            min-width, so without it a long category name pushes the
                            select past the card's right edge. */}
                        <input
                          type="datetime-local"
                          aria-label="Date and time"
                          value={editValues.time || ''}
                          onChange={e => setEditValues(v => ({ ...v, time: e.target.value }))}
                          className="w-full text-base border border-teal-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-teal-500 bg-white"
                        />
                        <div className="flex gap-2">
                          <MoneyInput
                            value={editValues.amount}
                            onChange={amount => setEditValues(v => ({ ...v, amount }))}
                            aria-label="Amount"
                            placeholder="Amount"
                            className="flex-1 min-w-0 text-base border border-teal-300 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-teal-500"
                          />
                          <select
                            aria-label="Category"
                            value={editValues.category}
                            onChange={e => setEditValues(v => ({ ...v, category: e.target.value }))}
                            className="flex-1 min-w-0 truncate text-base border border-teal-300 rounded-lg px-2 py-2 focus:outline-none focus:ring-2 focus:ring-teal-500 bg-white"
                          >
                            {categories.map(c => (
                              <option key={c} value={c.toLowerCase()}>{toTitleCase(c)}</option>
                            ))}
                          </select>
                        </div>
                        <ProjectField projects={projects} failed={projectsFailed} onRetry={loadProjects}
                          value={editValues.project} onChange={project => setEditValues(v => ({ ...v, project }))} />
                        <div className="flex gap-2">
                          <button onClick={() => saveEdit(tid)} disabled={editSaving}
                            className="flex-1 py-2 rounded-lg bg-teal-600 text-white text-sm font-semibold hover:bg-teal-700 disabled:opacity-50">
                            {editSaving ? 'Saving…' : 'Save'}
                          </button>
                          <button onClick={cancelEdit}
                            className="flex-1 py-2 rounded-lg border border-gray-200 text-gray-600 text-sm hover:bg-gray-100">
                            Cancel
                          </button>
                        </div>
                        <button onClick={() => setToDelete(t)} disabled={deleting === tid} aria-label={`Delete ${t.description}`}
                          className="w-full py-2 rounded-lg text-red-600 text-sm font-medium hover:bg-red-50 disabled:opacity-50">
                          {deleting === tid ? 'Deleting…' : 'Delete'}
                        </button>
                      </div>
                    );
                  }
                  return (
                    <SwipeToDelete key={tid} onDelete={() => setToDelete(t)} disabled={deleting === tid}>
                      <div className="flex items-center gap-3 px-4 py-3 bg-white dark:bg-slate-800 active:bg-gray-50">
                        {/* Type stripe */}
                        <div className={`w-1 self-stretch rounded-full shrink-0 ${t.type === 'income' ? 'bg-emerald-400' : 'bg-rose-400'}`} />
                        {/* Text */}
                        <div className="flex-1 min-w-0">
                          <div className="flex items-baseline justify-between gap-2">
                            <span className="font-medium text-gray-900 dark:text-slate-100 truncate text-sm">{t.description}</span>
                            <span className={`font-semibold text-sm tabular-nums shrink-0 ${t.type === 'income' ? 'text-emerald-600' : 'text-rose-600'}`}>
                              {t.type === 'income' ? '+' : '−'}{formatAmount(t.amount)}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5 mt-0.5">
                            <span className="text-xs text-gray-400 dark:text-slate-500">{toTitleCase(t.category)}</span>
                            <span className="text-gray-200 dark:text-slate-600">·</span>
                            <span className="text-xs text-gray-400 dark:text-slate-500">{formatDate(t.time, t.transaction_timezone)}</span>
                          </div>
                        </div>
                        <button onClick={() => repeat(t)} aria-label={`Repeat ${t.description}`}
                          className="w-10 h-11 -my-1 -ml-2 -mr-3 flex items-center justify-center shrink-0 text-gray-400 hover:text-teal-500 active:text-teal-600 transition-colors">
                          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />
                          </svg>
                        </button>
                        {/* Edit */}
                        <button onClick={() => startEdit(t)} aria-label={`Edit ${t.description}`}
                          className="w-10 h-11 -my-1 -mr-2 flex items-center justify-center shrink-0 text-gray-400 hover:text-teal-500 active:text-teal-600 transition-colors">
                          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                              d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
                          </svg>
                        </button>
                      </div>
                    </SwipeToDelete>
                  );
                })}
              </div>

              {/* ── Desktop table (hidden on mobile) ── */}
              <div className="hidden sm:block overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-gray-50 text-gray-500 text-xs uppercase tracking-wider">
                      <th className="hidden sm:table-cell px-5 py-3 text-left font-medium w-8">#</th>
                      <th className="px-3 sm:px-5 py-3 text-left font-medium">Description</th>
                      <th className="px-3 sm:px-5 py-3 text-left font-medium hidden sm:table-cell">Category</th>
                      <th className="px-3 sm:px-5 py-3 text-right font-medium whitespace-nowrap">Amount</th>
                      <th className={`px-5 py-3 text-left font-medium ${searchingAll ? '' : 'hidden md:table-cell'}`}>Time</th>
                      <th className="px-2 lg:px-5 py-3 text-center font-medium w-10"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {txns.map((t, i) => {
                      const tid     = t.id || t._id;
                      const isEditing = editingId === tid;
                      return (
                        <tr key={tid} className={`transition-colors ${isEditing ? 'bg-teal-50' : 'hover:bg-gray-50'}`}>
                          <td className="hidden sm:table-cell px-5 py-3 text-gray-400">{(page - 1) * LIMIT + i + 1}</td>

                          {/* Description + category hint on mobile */}
                          <td className="px-3 sm:px-5 py-3 font-medium text-gray-900 max-w-[120px] sm:max-w-44 lg:max-w-xs">
                            {isEditing ? (
                              <input
                                autoFocus
                                aria-label="Description"
                                value={editValues.description}
                                onChange={e => setEditValues(v => ({ ...v, description: e.target.value }))}
                                onKeyDown={e => { if (e.key === 'Enter') saveEdit(tid); if (e.key === 'Escape') cancelEdit(); }}
                                className="w-full text-sm border border-teal-300 rounded-lg px-2 py-1 focus:outline-none focus:ring-2 focus:ring-teal-500"
                              />
                            ) : (
                              <>
                                <span className="truncate block">{t.description}</span>
                                <span className="block sm:hidden text-xs text-gray-400 font-normal truncate mt-0.5">{toTitleCase(t.category)}</span>
                              </>
                            )}
                          </td>

                          {/* Category — desktop only */}
                          <td className="px-3 sm:px-5 py-3 text-gray-500 hidden sm:table-cell">
                            {isEditing ? (
                              <div className="space-y-1.5">
                                <select
                                  aria-label="Category"
                                  value={editValues.category}
                                  onChange={e => setEditValues(v => ({ ...v, category: e.target.value }))}
                                  className="text-xs border border-teal-300 rounded-lg px-2 py-1 focus:outline-none focus:ring-2 focus:ring-teal-500 bg-white"
                                >
                                  {categories.map(c => (
                                    <option key={c} value={c.toLowerCase()}>{toTitleCase(c)}</option>
                                  ))}
                                </select>
                                <ProjectField projects={projects} failed={projectsFailed} onRetry={loadProjects} stacked
                                  value={editValues.project} onChange={project => setEditValues(v => ({ ...v, project }))} />
                              </div>
                            ) : (
                              <button
                                onClick={() => { setCategoryFilter(t.category); setPage(1); }}
                                className={`px-2 py-0.5 rounded-md text-xs transition-colors hover:bg-teal-100 hover:text-teal-700 ${
                                  categoryFilter === t.category ? 'bg-teal-100 text-teal-700 font-medium' : 'bg-gray-100 text-gray-600'
                                }`}
                                title="Filter by this category"
                              >
                                {toTitleCase(t.category)}
                              </button>
                            )}
                          </td>

                          {/* Type is encoded by the sign + colour rather than a
                              separate badge column — same convention as the mobile
                              cards and the Reports table. */}
                          <td className={`px-3 sm:px-5 py-3 text-right font-semibold text-xs sm:text-sm tabular-nums whitespace-nowrap ${
                            isEditing ? 'text-gray-800' : t.type === 'income' ? 'text-emerald-600' : 'text-rose-600'
                          }`}>
                            {isEditing ? (
                              <MoneyInput
                                value={editValues.amount}
                                onChange={amount => setEditValues(v => ({ ...v, amount }))}
                                aria-label="Amount"
                                onKeyDown={e => { if (e.key === 'Enter') saveEdit(tid); if (e.key === 'Escape') cancelEdit(); }}
                                className="w-24 text-right text-sm border border-teal-300 rounded-lg px-2 py-1 focus:outline-none focus:ring-2 focus:ring-teal-500"
                              />
                            ) : (
                              <span title={t.type === 'income' ? 'Income' : 'Expense'}>
                                {t.type === 'income' ? '+' : '−'}{formatAmount(t.amount)}
                              </span>
                            )}
                          </td>
                          <td className={`px-5 py-3 text-gray-400 text-xs whitespace-nowrap ${searchingAll ? '' : 'hidden md:table-cell'}`}>
                            {isEditing ? (
                              <input
                                type="datetime-local"
                                aria-label="Date and time"
                                value={editValues.time || ''}
                                onChange={e => setEditValues(v => ({ ...v, time: e.target.value }))}
                                onKeyDown={e => { if (e.key === 'Enter') saveEdit(tid); if (e.key === 'Escape') cancelEdit(); }}
                                className="text-sm border border-teal-300 rounded-lg px-2 py-1 focus:outline-none focus:ring-2 focus:ring-teal-500 bg-white"
                              />
                            ) : formatDate(t.time, t.transaction_timezone)}
                          </td>

                          {/* Actions */}
                          <td className="px-2 lg:px-5 py-3 text-center">
                            {isEditing ? (
                              <div className="flex items-center justify-center gap-1">
                                <button onClick={() => saveEdit(tid)} disabled={editSaving}
                                  className="px-2 py-1 rounded-lg bg-teal-600 text-white text-xs font-semibold hover:bg-teal-700 disabled:opacity-50">
                                  {editSaving ? '…' : 'Save'}
                                </button>
                                <button onClick={cancelEdit} aria-label="Cancel"
                                  className="px-2 py-1 rounded-lg text-gray-500 text-xs hover:bg-gray-100">✕</button>
                              </div>
                            ) : (
                              <div className="flex items-center justify-center gap-0.5">
                                <button onClick={() => repeat(t)} aria-label={`Repeat ${t.description}`}
                                  className="p-1.5 rounded-lg text-gray-400 hover:text-teal-600 hover:bg-teal-50 transition-colors"
                                  title="Repeat">
                                  <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />
                                  </svg>
                                </button>
                                <button onClick={() => startEdit(t)} aria-label={`Edit ${t.description}`}
                                  className="p-1.5 rounded-lg text-gray-400 hover:text-teal-600 hover:bg-teal-50 transition-colors"
                                  title="Edit">
                                  <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
                                  </svg>
                                </button>
                                <button onClick={() => setToDelete(t)} disabled={deleting === tid} aria-label={`Delete ${t.description}`}
                                  className="p-1.5 rounded-lg text-gray-400 hover:text-red-500 hover:bg-red-50 transition-colors disabled:opacity-40"
                                  title="Delete">
                                  {deleting === tid ? (
                                    <span className="w-3.5 h-3.5 bg-gray-200 rounded animate-pulse inline-block" />
                                  ) : (
                                    <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                                    </svg>
                                  )}
                                </button>
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              </>
            )}

            {!error && (
              <Pagination
                page={data.page}
                totalPages={data.totalPages}
                total={data.total}
                limit={LIMIT}
                onPage={setPage}
              />
            )}
          </div>
        </main>
      </div>
      {toDelete && (
        <ConfirmModal
          title="Delete this transaction?"
          message={`${toDelete.description}, ${formatAmount(toDelete.amount)}. This cannot be undone.`}
          confirmLabel="Delete"
          danger
          onCancel={() => setToDelete(null)}
          onConfirm={handleDelete}
        />
      )}
    </AuthGuard>
  );
}

function StatCard({ label, value, tip }) {
  return (
    <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-4 sm:p-5">
      <div className="flex items-center gap-1.5 mb-2 sm:mb-3">
        <span className="text-xs sm:text-sm text-gray-500">{label}</span>
        {tip && <Tooltip text={tip} fixed />}
      </div>
      <div className="text-lg sm:text-xl font-bold text-gray-900 tabular-nums">{value}</div>
    </div>
  );
}

function BudgetCard({ expense, budget, perDay, month, onSaved }) {
  const formatAmount = useFormatAmount();
  const { currency, numberFormat } = useCurrency();
  const [editing, setEditing]         = useState(false);
  const [input, setInput]             = useState(0);
  const [updateDefault, setUpdateDefault] = useState(true);
  const [saved, setSaved]             = useState(false);
  const [saving, setSaving]           = useState(false);

  const pct      = budget > 0 ? Math.round((expense / budget) * 100) : null;
  const barPct   = budget > 0 ? Math.min((expense / budget) * 100, 100) : 0;
  const over     = budget > 0 && expense > budget;
  const barColor = pct === null ? 'bg-gray-200' : over ? 'bg-rose-500' : pct >= 80 ? 'bg-amber-400' : 'bg-emerald-500';
  const pctColor = pct === null ? '' : over ? 'text-rose-600' : pct >= 80 ? 'text-amber-600' : 'text-emerald-600';

  const startEdit = () => {
    setInput(budget);
    setUpdateDefault(true);
    setSaved(false);
    setEditing(true);
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await setBudget(month, input, updateDefault);
      await onSaved();
      setEditing(false);
      setSaved({ amount: input, wasDefault: updateDefault });
      setTimeout(() => setSaved(false), 4000);
    } catch (e) {
      alert(e.message);
    } finally {
      setSaving(false);
    }
  };

  const remaining = budget - expense;

  return (
    <div className="col-span-2 sm:col-span-1 bg-white rounded-2xl border border-gray-200 shadow-sm p-4 sm:p-5">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-1.5">
          <span className="text-xs sm:text-sm text-gray-500">Budget</span>
          <Tooltip text="Per-month spending budget. Each month is tracked independently. Saving a new amount also updates the default for future months." fixed />
        </div>
        <button onClick={startEdit} title="Edit budget for this month" className="relative p-4 -m-4 text-gray-400 hover:text-teal-600 transition-colors">
          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" />
          </svg>
        </button>
      </div>

      {editing ? (
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <MoneyInput
              autoFocus
              aria-label="Budget for this month"
              value={input}
              onChange={setInput}
              onKeyDown={e => { if (e.key === 'Enter') handleSave(); if (e.key === 'Escape') setEditing(false); }}
              className="flex-1 min-w-0 text-base sm:text-sm border border-gray-200 rounded-lg px-2 py-1.5 focus:outline-none focus:ring-2 focus:ring-teal-500"
              placeholder={amountToInput(5000000, currency, numberFormat)}
            />
            <button onClick={handleSave} disabled={saving} className="px-2.5 py-1.5 rounded-lg bg-teal-600 text-white text-xs font-semibold hover:bg-teal-700 disabled:opacity-50 shrink-0">
              {saving ? '…' : 'Save'}
            </button>
            <button onClick={() => setEditing(false)} aria-label="Cancel" className="px-2.5 py-1.5 rounded-lg text-gray-500 text-xs hover:bg-gray-100 shrink-0">✕</button>
          </div>
          <label className="flex items-center gap-2 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={updateDefault}
              onChange={e => setUpdateDefault(e.target.checked)}
              className="w-3.5 h-3.5 rounded accent-teal-600"
            />
            <span className="text-xs text-gray-500">Set as default for future months</span>
          </label>
        </div>
      ) : budget === 0 ? (
        <>
          <div className="text-xl font-bold text-gray-900 mb-1">{formatAmount(expense)} <span className="text-sm font-normal text-gray-400">spent</span></div>
          <button onClick={startEdit} className="text-xs text-teal-600 hover:underline font-medium">+ Set budget for this month</button>
        </>
      ) : (
        <>
          <div className="text-xl font-bold text-gray-900 mb-2">
            {formatAmount(expense)}
            <span className="text-sm font-medium text-gray-400 ml-1.5">/ {formatAmount(budget)}</span>
          </div>
          <div className="flex items-center gap-2 mb-1.5">
            <div className="flex-1 h-1.5 bg-gray-100 rounded-full overflow-hidden">
              <div className={`h-1.5 rounded-full transition-all duration-300 ${barColor}`} style={{ width: `${barPct}%` }} />
            </div>
            <span className={`text-xs font-semibold tabular-nums shrink-0 ${pctColor}`}>{pct}%</span>
          </div>
          {over ? (
            <p className="text-xs font-medium text-rose-600">{formatAmount(expense - budget)} over budget</p>
          ) : pct >= 80 ? (
            <p className="text-xs font-medium text-amber-600">{formatAmount(remaining)} remaining, watch it</p>
          ) : (
            <p className="text-xs text-gray-400">{formatAmount(remaining)} remaining</p>
          )}
          {perDay !== null && (
            <p className="text-xs text-gray-500 mt-0.5">About {formatAmount(perDay)} a day until the month ends</p>
          )}
        </>
      )}

      {saved && (
        <p className="text-xs text-teal-600 mt-2 font-medium">
          {saved.wasDefault
            ? 'Saved. Future months will default to this amount.'
            : 'Saved for this month only.'}
        </p>
      )}
    </div>
  );
}

