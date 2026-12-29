'use client';
import { useCallback, useState, useEffect, useId, useRef } from 'react';
import { useRouter } from 'next/navigation';
import useEscape from '@/components/useEscape';
import LoadFailed from '@/components/LoadFailed';
import DateTimePicker from '@/components/DateTimePicker';
import { addTransaction, getCategories, getCategorySuggestions, getPastDescriptions, getRangeTransactions, getTransactions, suggestCategory, updatePreferences } from '@/lib/api';
import MoneyInput from '@/components/MoneyInput';
import { CURRENCIES, currencySymbol, toTitleCase } from '@/lib/format';
import { useFormatAmount, useCurrency } from '@/components/CurrencyContext';
import { useToast } from '@/components/ToastContext';
import { takeAddPrefill } from '@/lib/addPrefill';
import { readBack, readEntryLine } from '@/lib/entryLine';
import { inTime } from '@/lib/inTime';

function CategoryCombobox({ value, onChange, categories, failed, onRetry }) {
  const [open,  setOpen]  = useState(false);
  const [query, setQuery] = useState('');
  const containerRef      = useRef(null);
  const triggerRef        = useRef(null);

  const close = () => {
    setOpen(false);
    setQuery('');
  };

  useEscape(open, close, triggerRef);

  useEffect(() => {
    const handler = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) close();
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const filtered   = categories.filter(c => c.toLowerCase().includes(query.toLowerCase()));
  const trimmed    = query.trim().toLowerCase();
  const exactMatch = categories.some(c => c.toLowerCase() === trimmed);
  const showCreate = trimmed && !exactMatch;

  const select = (cat) => {
    onChange(cat.toLowerCase());
    close();
    triggerRef.current?.focus();
  };

  const clear = () => {
    onChange('');
    close();
    triggerRef.current?.focus();
  };

  const handleSearchKeyDown = (e) => {
    if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
    e.preventDefault(); // Enter would save the entry
    if (trimmed) select(trimmed);
  };

  const handleArrows = (e) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!step || e.nativeEvent.isComposing) return;
    e.preventDefault(); // the list would scroll as well
    const stops = [...e.currentTarget.querySelectorAll('input, li button')];
    stops[stops.indexOf(document.activeElement) + step]?.focus();
  };

  return (
    <div
      ref={containerRef}
      className="relative"
      // Safari reports no target when a button is clicked, and that must not close the list.
      onBlur={(e) => { if (e.relatedTarget && !containerRef.current.contains(e.relatedTarget)) close(); }}
    >
      {/* Trigger button */}
      <button
        ref={triggerRef}
        type="button"
        aria-expanded={open}
        onClick={() => open ? close() : setOpen(true)}
        className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl border text-sm hover:border-teal-400 focus:outline-none focus:ring-2 focus:ring-teal-500 transition ${
          value ? 'border-teal-400 bg-teal-50' : 'border-gray-300 bg-white'
        }`}
      >
        <span className={value ? 'text-gray-900 font-medium capitalize' : 'text-gray-400'}>
          {value ? toTitleCase(value) : 'Select or create a category…'}
        </span>
        <svg
          className={`w-4 h-4 shrink-0 ${value ? 'ml-9' : 'ml-2'} text-gray-400 transition-transform ${open ? 'rotate-180' : ''}`}
          fill="none" stroke="currentColor" viewBox="0 0 24 24"
        >
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
        </svg>
      </button>
      {value && (
        <button
          type="button"
          onClick={clear}
          aria-label="Clear category"
          title="Clear"
          className="absolute right-9 top-1/2 -translate-y-1/2 p-2 text-gray-400 hover:text-gray-600 text-xs leading-none rounded transition-colors"
        >
          ✕
        </button>
      )}

      {/* Dropdown panel */}
      {open && (
        <div onKeyDown={handleArrows} className="absolute z-20 top-full mt-1.5 w-full bg-white border border-gray-200 rounded-xl shadow-lg overflow-hidden">
          {/* Search */}
          <div className="p-2 border-b border-gray-100">
            <input
              autoFocus
              type="text"
              aria-label="Search categories"
              placeholder="Search or type to create…"
              value={query}
              autoComplete="off"
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={handleSearchKeyDown}
              className="w-full px-3 py-1.5 text-base border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500 bg-white"
            />
          </div>

          <ul className="max-h-52 overflow-y-auto py-1">
            {filtered.map(c => (
              <li key={c}>
                <button
                  type="button"
                  onClick={() => select(c)}
                  className={`w-full px-3.5 py-2 text-sm text-left cursor-pointer transition-colors flex items-center justify-between gap-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-teal-600 ${
                    value === c.toLowerCase()
                      ? 'bg-teal-50 text-teal-700 font-medium'
                      : 'text-gray-700 hover:bg-gray-50'
                  }`}
                >
                  <span className="flex items-center gap-1.5 min-w-0">
                    <span className="capitalize truncate">{toTitleCase(c)}</span>
                    {looksLikeSavings(c) && (
                      <span className="shrink-0 text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-emerald-100 text-emerald-700">savings</span>
                    )}
                  </span>
                  {value === c.toLowerCase() && (
                    <svg className="w-3.5 h-3.5 text-teal-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
                    </svg>
                  )}
                </button>
              </li>
            ))}

            {failed && (
              <li className="px-3.5 py-2 text-sm text-gray-700 flex items-center justify-between gap-2">
                <span role="alert">Could not load your categories.</span>
                <button type="button" onClick={onRetry} className="px-2 py-1.5 font-semibold text-teal-700 hover:text-teal-800">Retry</button>
              </li>
            )}

            {filtered.length === 0 && !showCreate && !failed && (
              <li className="px-3.5 py-4 text-sm text-gray-400 text-center">
                No categories yet — type to create one
              </li>
            )}

            {showCreate && (
              <li className="border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => select(trimmed)}
                  className="w-full px-3.5 py-2.5 text-sm text-left cursor-pointer text-teal-600 hover:bg-teal-50 flex items-center gap-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-teal-600"
                >
                  <span className="w-5 h-5 rounded-full bg-teal-100 flex items-center justify-center text-teal-500 font-bold text-xs shrink-0">+</span>
                  Create &ldquo;{toTitleCase(trimmed)}&rdquo;
                </button>
              </li>
            )}
          </ul>
        </div>
      )}
    </div>
  );
}

// Four rows end above the save button on a phone.
const MAX_MATCHES = 4;

function DescriptionInput({ value, onChange, onPick, past, showCategory }) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const listRef = useRef(null);
  const listId = useId();

  const typed = value.trim().toLowerCase();
  const startsWithTyped = (p) => p.description.toLowerCase().startsWith(typed);
  const matches = open && typed
    ? past
      .filter(p => p.description.toLowerCase().includes(typed))
      .sort((a, b) => startsWithTyped(b) - startsWithTyped(a))
      .slice(0, MAX_MATCHES)
    : [];

  // On a phone the keyboard and the bottom bar can sit on top of the list.
  useEffect(() => {
    listRef.current?.scrollIntoView({ block: 'nearest' });
  }, [matches.length]);

  const show = (visible) => {
    setOpen(visible);
    setActive(-1);
  };

  const pick = (entry) => {
    onPick(entry);
    show(false);
  };

  const handleKeyDown = (e) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'ArrowDown' && !matches.length) return show(true);
    if (!matches.length) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const last = matches.length - 1;
      setActive(e.key === 'ArrowDown' ? (active >= last ? 0 : active + 1) : (active <= 0 ? last : active - 1));
    } else if (e.key === 'Enter' && matches[active]) {
      e.preventDefault();
      pick(matches[active]);
    } else if (e.key === 'Escape') {
      show(false);
    }
  };

  return (
    <div className="relative">
      <input
        type="text"
        role="combobox"
        aria-label="Description"
        aria-autocomplete="list"
        aria-expanded={matches.length > 0}
        aria-controls={listId}
        aria-activedescendant={matches[active] ? `${listId}-${active}` : undefined}
        autoComplete="off"
        required
        value={value}
        onChange={(e) => { onChange(e.target.value); show(true); }}
        onKeyDown={handleKeyDown}
        onBlur={() => show(false)}
        placeholder="e.g. Grocery shopping"
        className={inputCls}
      />
      <p role="status" className="sr-only">
        {matches.length > 0 && `${matches.length} past ${matches.length === 1 ? 'entry' : 'entries'} to choose from`}
      </p>
      {matches.length > 0 && (
        <ul
          ref={listRef}
          id={listId}
          role="listbox"
          aria-label="Past entries"
          className="absolute z-20 top-full mt-1.5 w-full scroll-mb-24 bg-white border border-gray-200 rounded-xl shadow-lg overflow-hidden"
        >
          {matches.map((p, i) => (
            <li
              key={p.description}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(p)}
              className={`flex items-center justify-between gap-3 min-h-11 px-3.5 text-sm cursor-pointer ${
                i === active ? 'bg-teal-700 text-white' : 'text-gray-900 hover:bg-gray-50'
              }`}
            >
              <span className="truncate">{p.description}</span>
              {showCategory && (
                <span className={`shrink-0 max-w-[45%] truncate text-xs ${i === active ? 'text-white' : 'text-gray-600'}`}>
                  {toTitleCase(p.category)}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** One line that fills in the form below. It never saves. */
function EntryLineInput({ inputRef, value, onChange, onFill, summary, quiet, currency }) {
  const id = useId();
  return (
    <form
      onSubmit={(e) => { e.preventDefault(); if (value.trim()) onFill(); else inputRef.current?.focus(); }}
      className="mb-6 pb-6 border-b border-gray-200"
    >
      <label htmlFor={id} className="block text-sm font-medium text-gray-700 mb-1.5">Type it in one line</label>
      <div className="flex gap-2">
        <input
          ref={inputRef}
          id={id}
          type="text"
          autoComplete="off"
          enterKeyHint="done"
          maxLength={200}
          aria-describedby={`${id}-help`}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={currency === 'IDR' ? 'makan siang 25rb kemarin' : 'lunch 12 yesterday'}
          className={`${inputCls} min-w-0`}
        />
        <button
          type="submit"
          className="shrink-0 px-4 rounded-xl border border-teal-600 text-sm font-semibold text-teal-700 hover:bg-teal-50 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-500"
        >
          Fill in
        </button>
      </div>
      {/* Quiet while the form is edited by hand, or every digit would be read out. */}
      <p id={`${id}-help`} role="status" aria-live={quiet ? 'off' : 'polite'} className={`mt-1.5 break-words ${summary ? 'text-sm text-gray-800 font-medium' : 'text-xs text-gray-600'}`}>
        {summary || 'This fills in the form below. Nothing is saved until you add it.'}
      </p>
    </form>
  );
}

// Display hint only — the authoritative savings grouping is the category's server-side `group`.
const SAVINGS_HINT_TERMS = [
  'saving', 'tabungan', 'nabung', 'menabung',
  'invest', 'investasi', 'reksa dana', 'reksadana', 'mutual fund',
  'stock', 'saham', 'crypto', 'bitcoin', 'obligasi', 'bonds',
  'deposit', 'deposito', 'emergency fund', 'dana darurat',
  'emas', 'gold', 'pension', 'pensiun',
];
const looksLikeSavings = (category) => {
  const c = (category || '').toLowerCase().trim();
  if (!c) return false;
  return SAVINGS_HINT_TERMS.some(term => c.includes(term) || term.includes(c));
};

function SidePanel() {
  const formatAmount = useFormatAmount();
  const [recent, setRecent]   = useState([]);
  const [todayIncome, setTodayIncome]   = useState(0);
  const [todayExpense, setTodayExpense] = useState(0);
  const [loadingPanel, setLoadingPanel] = useState(true);
  const [failed, setFailed]   = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const now = new Date();
    const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const today = `${month}-${String(now.getDate()).padStart(2, '0')}`;
    Promise.all([
      getTransactions({ month, sortBy: 'time', order: 'desc', limit: 5 }),
      getRangeTransactions(today, today),
    ])
      .then(([latest, day]) => {
        setTodayIncome(day.data?.income ?? 0);
        setTodayExpense(day.data?.expense ?? 0);
        setRecent(latest.data?.transactions || []);
        setFailed(false);
      })
      .catch(() => setFailed(true))
      .finally(() => setLoadingPanel(false));
  }, [attempt]);

  if (failed && !loadingPanel) {
    return (
      <div className="bg-white rounded-2xl border border-gray-200 shadow-sm">
        <LoadFailed what="your recent transactions" onRetry={() => { setLoadingPanel(true); setAttempt(n => n + 1); }} />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Today summary */}
      <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-5">
        <h3 className="text-sm font-semibold text-gray-700 mb-4">Today&apos;s Summary</h3>
        {loadingPanel ? (
          <div className="space-y-2">
            <div className="h-4 bg-gray-100 rounded animate-pulse w-3/4" />
            <div className="h-4 bg-gray-100 rounded animate-pulse w-1/2" />
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-xs text-gray-500">
                <span className="w-2 h-2 rounded-full bg-emerald-400 inline-block" />
                Income
              </span>
              <span className="text-sm font-semibold text-emerald-600">{formatAmount(todayIncome)}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 text-xs text-gray-500">
                <span className="w-2 h-2 rounded-full bg-rose-400 inline-block" />
                Expense
              </span>
              <span className="text-sm font-semibold text-rose-600">{formatAmount(todayExpense)}</span>
            </div>
            <div className="pt-2 border-t border-gray-100 flex items-center justify-between">
              <span className="text-xs text-gray-400">Net</span>
              <span className={`text-sm font-bold ${todayIncome - todayExpense >= 0 ? 'text-gray-800' : 'text-rose-600'}`}>
                {formatAmount(todayIncome - todayExpense)}
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Recent transactions */}
      <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-5">
        <h3 className="text-sm font-semibold text-gray-700 mb-3">Recent Transactions</h3>
        {loadingPanel ? (
          <div className="space-y-3">
            {[1,2,3].map(i => (
              <div key={i} className="flex items-center gap-3">
                <div className="w-7 h-7 rounded-full bg-gray-100 animate-pulse shrink-0" />
                <div className="flex-1 space-y-1">
                  <div className="h-3 bg-gray-100 rounded animate-pulse w-3/4" />
                  <div className="h-3 bg-gray-100 rounded animate-pulse w-1/2" />
                </div>
              </div>
            ))}
          </div>
        ) : recent.length === 0 ? (
          <p className="text-xs text-gray-400 text-center py-4">No transactions this month</p>
        ) : (
          <ul className="space-y-3">
            {recent.map(t => (
              <li key={t.id || t._id} className="flex items-center gap-3">
                <span className={`w-7 h-7 rounded-full flex items-center justify-center text-xs shrink-0 ${
                  t.type === 'income' ? 'bg-emerald-50 text-emerald-600' : 'bg-rose-50 text-rose-600'
                }`}>
                  {t.type === 'income' ? '↑' : '↓'}
                </span>
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-medium text-gray-800 truncate">{t.description}</p>
                  <p className="text-xs text-gray-400">{toTitleCase(t.category)}</p>
                </div>
                <span className={`text-xs font-semibold shrink-0 ${
                  t.type === 'income' ? 'text-emerald-600' : 'text-rose-600'
                }`}>
                  {formatAmount(t.amount)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

export default function AddPage() {
  const router = useRouter();
  const toast = useToast();
  const amountRef = useRef(null);
  const lineRef = useRef(null);
  const lookup = useRef(0); // the newest category lookup; an older answer is dropped
  const { currency, applyPreferences } = useCurrency();
  const formatAmount = useFormatAmount();
  const [categories, setCategories]   = useState([]);
  const [categoriesFailed, setCategoriesFailed] = useState(false);
  const [suggestions, setSuggestions] = useState([]);
  const [past, setPast] = useState(null); // null = not known, [] = no entries yet
  const [newCurrency, setNewCurrency] = useState(null); // set while it is being saved
  const [tz] = useState(() => Intl.DateTimeFormat().resolvedOptions().timeZone);
  const [form, setForm] = useState(() => {
    const prefill = takeAddPrefill();
    return {
      description: prefill?.description ?? '',
      amount: prefill?.amount ?? 0,
      type: prefill?.type ?? 'expense',
      category: prefill?.category?.toLowerCase() ?? '',
      categoryFilled: false, // true when a past entry or the line chose it, so the next one may replace it
      time: new Date(),
      // Who filled each field: 'line', 'ai' or 'user'. Nothing means it was empty or came with the form.
      from: prefill ? { type: 'user' } : {},
    };
  });
  const [line, setLine] = useState('');
  const [read, setRead] = useState(null); // what the line gave, until the next save
  const [looking, setLooking] = useState(false);
  const [edited, setEdited] = useState(false); // by hand, since the line was last typed in
  const [error,   setError]   = useState('');
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);
  const [savedCount, setSavedCount] = useState(0);

  // Filtered by type so income categories don't show while adding an expense; most recently used first.
  const loadCategories = useCallback(() => {
    getCategories(form.type, { recent: true })
      .then(res => { setCategories(res.data?.categories || []); setCategoriesFailed(false); })
      .catch(() => setCategoriesFailed(true));
  }, [form.type]);

  useEffect(() => { loadCategories(); }, [loadCategories, savedCount]);

  useEffect(() => {
    getCategorySuggestions(form.type)
      .then(res => setSuggestions(res.data?.suggestions || []))
      .catch(() => {});
  }, [form.type]);

  useEffect(() => {
    getPastDescriptions()
      .then(res => setPast(res.data?.descriptions ?? null))
      .catch(() => setPast(null));
  }, [savedCount]);

  const edit = (values) => {
    setEdited(true);
    setForm(f => ({
      ...f, ...values, from: { ...f.from, ...Object.fromEntries(Object.keys(values).map(field => [field, 'user'])) },
    }));
  };
  const setCategory = (category) => edit({ category, categoryFilled: false });
  const canFillCategory = !form.category || form.categoryFilled;

  const pickPast = ({ description, category }) =>
    edit({ description, ...(canFillCategory && { category, categoryFilled: true }) });

  /** A category the user already has: used for the same description before, or chosen by the server. */
  const findCategory = async (type, description, before) => {
    if (before) {
      const own = type === form.type && categories.length ? categories : (await getCategories(type)).data?.categories ?? [];
      const category = own.map(c => c.toLowerCase()).find(c => c === before.category.toLowerCase());
      if (category) return { category };
    }
    return (await inTime(suggestCategory(description, type), 8000)).data;
  };

  const fillFromLine = async () => {
    if (loading || success) return; // the line stays, ready for the next entry
    const entry = readEntryLine(line, { currency, now: new Date() });
    // The line replaces what a line filled in, never what the user entered.
    const fromLine = (field) => form.from[field] === 'line' || form.from[field] === 'ai';
    const keeps = {
      amount: form.amount > 0 && !fromLine('amount'),
      description: Boolean(form.description.trim()) && !fromLine('description'),
      category: Boolean(form.category) && !fromLine('category'),
      time: form.from.time === 'user',
    };
    keeps.type = form.from.type === 'user' || keeps.category; // a category belongs to one type

    const description = keeps.description ? form.description : entry.description;
    const before = (past ?? []).filter(p => p.description.trim().toLowerCase() === description.trim().toLowerCase());
    const pastType = before.length > 0 && before.every(p => p.type === before[0].type) ? before[0].type : null;
    const readType = entry.type === 'expense' ? pastType ?? 'expense' : entry.type ?? pastType;
    const type = keeps.type ? form.type : readType ?? 'expense';
    // Without a date in the line, a day from the last line goes back to today.
    const time = keeps.time ? form.time : entry.date ?? (fromLine('time') || entry.dateUnread ? new Date() : form.time);

    setRead({
      ...entry,
      typeUnread: !keeps.type && !readType,
      keptCategory: keeps.category && form.category,
      kept: [
        keeps.type && readType && readType !== form.type && 'type',
        keeps.amount && entry.amount !== null && entry.amount !== form.amount && 'amount',
        keeps.description && entry.description && entry.description !== form.description && 'description',
        keeps.time && entry.date && (entry.date.toDateString() !== form.time.toDateString() || (entry.timeRead && entry.date.toTimeString().slice(0, 5) !== form.time.toTimeString().slice(0, 5))) && 'date',
      ].filter(Boolean),
    });
    setForm(f => ({
      ...f,
      type,
      description,
      time,
      ...(!keeps.amount && { amount: entry.amount ?? 0 }),
      ...(!keeps.category && { category: '', categoryFilled: false }),
      from: {
        type: keeps.type ? f.from.type : readType && 'line',
        amount: keeps.amount ? f.from.amount : entry.amount !== null && 'line',
        description: keeps.description ? f.from.description : entry.description && 'line',
        category: keeps.category ? f.from.category : null,
        time: keeps.time ? 'user' : entry.date && 'line',
      },
    }));
    if (!keeps.amount && entry.amount === null) amountRef.current?.focus();
    // On a phone the keyboard would hide the form that has to be checked.
    else if (window.matchMedia('(pointer: coarse)').matches) lineRef.current?.blur();

    const id = ++lookup.current;
    if (!description || keeps.category) return setLooking(false);
    setLooking(true);
    // Any failure leaves the category for the user to choose.
    const found = await findCategory(type, description, before.find(p => p.type === type)).catch(() => null);
    if (id !== lookup.current) return;
    setLooking(false);
    if (!found?.category) return;
    // An answer for a description or type that has changed since is no answer.
    setForm(f => (f.category || f.type !== type || f.description !== description ? f : {
      ...f, category: found.category, categoryFilled: true, from: { ...f.from, category: found.byAi ? 'ai' : 'line' },
    }));
  };

  const summary = read && readBack({
    type: form.type,
    typeUnread: read.typeUnread && form.from.type !== 'user',
    amount: form.amount > 0 ? formatAmount(form.amount) : null,
    problem: read.problem,
    currency,
    date: form.time,
    dateUnread: read.dateUnread && form.from.time !== 'user',
    timeRead: read.timeRead,
    kept: read.kept,
    category: read.keptCategory && read.keptCategory === form.category ? toTitleCase(form.category) : null,
  });

  const changeCurrency = async (code) => {
    if (newCurrency || loading) return;
    setError('');
    setNewCurrency(code);
    try {
      const res = await updatePreferences({ currency: code });
      applyPreferences(res.data);
      // Cleared, not converted: "1.500" is a different number in another currency.
      edit({ amount: 0 });
    } catch (err) {
      setError(err.message || 'Failed to save the currency');
    } finally {
      setNewCurrency(null);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const addAnother = e.nativeEvent.submitter?.value === 'another';
    setError('');
    setLoading(true);
    try {
      const d = form.time;
      const pad = (n) => String(n).padStart(2, '0');
      const timeValue = `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:00`;
      const payload = {
        description: form.description,
        category:    form.category.trim().toLowerCase(),
        amount:      form.amount,
        type:        form.type,
        time:        timeValue,
        transaction_timezone: tz,
        currency,
      };
      await addTransaction(payload);
      if (addAnother) {
        lookup.current += 1;
        setLooking(false);
        // Only what was sent is cleared: the user may already be typing the next one.
        setForm(f => ({
          ...f,
          amount: f.amount === form.amount ? 0 : f.amount,
          description: f.description === form.description ? '' : f.description,
          category: f.category === form.category ? '' : f.category,
          from: { time: f.from.time === 'line' && 'line' },
        }));
        setSavedCount(n => n + 1);
        toast('Transaction added');
        (read || lineRef.current?.value ? lineRef : amountRef).current?.focus();
        setLine(now => (now === line ? '' : now));
        setRead(null);
        return;
      }
      setSuccess(true);
      setTimeout(() => router.push('/dashboard'), 1200);
    } catch (err) {
      setError(err.message || 'Failed to add transaction');
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <div>
        <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 pb-24 md:pb-6">
          <h1 className="text-xl font-bold text-gray-900 mb-6">Add Transaction</h1>

          <div className="flex flex-col lg:flex-row gap-6 items-stretch lg:items-start">

            {/* ── Left: form ── */}
            <div className="flex-1 min-w-0">
              <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-6">
                {success && (
                  <div className="mb-4 p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 text-sm flex items-center gap-2">
                    <span>✓</span> Transaction added! Redirecting…
                  </div>
                )}
                {error && (
                  <div role="alert" className="mb-4 p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">
                    {error}
                  </div>
                )}

                <EntryLineInput
                  inputRef={lineRef}
                  value={line}
                  onChange={(text) => { setLine(text); setEdited(false); }}
                  onFill={fillFromLine}
                  summary={summary}
                  quiet={edited}
                  currency={currency}
                />

                <form onSubmit={handleSubmit} className="space-y-5">

                  {/* Type toggle — pill style, prominent */}
                  <Field label="Type" from={form.from.type}>
                    <div className="grid grid-cols-2 gap-1.5 p-1 bg-gray-100 rounded-xl">
                      {['income', 'expense'].map((t) => (
                        <button
                          type="button"
                          key={t}
                          onClick={() => edit({ type: t, category: '' })}
                          className={`py-3 rounded-lg text-sm font-bold transition-all ${
                            form.type === t
                              ? t === 'income'
                                ? 'bg-emerald-700 text-white shadow-sm'
                                : 'bg-rose-600 text-white shadow-sm'
                              : 'text-gray-400 hover:text-gray-600'
                          }`}
                        >
                          {t === 'income' ? '↑ Income' : '↓ Expense'}
                        </button>
                      ))}
                    </div>
                    <input type="hidden" name="type" value={form.type} required />
                  </Field>

                  {/* Amount — large, prominent */}
                  <Field label={`Amount (${currency})`} from={form.from.amount}>
                    <div className="relative">
                      <span className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400 font-semibold">{currencySymbol(currency)}</span>
                      <MoneyInput
                        ref={amountRef}
                        aria-label="Amount"
                        required
                        value={form.amount}
                        onChange={(amount) => edit({ amount })}
                        placeholder="0"
                        className="w-full pl-12 pr-4 py-4 rounded-xl border border-gray-300 text-2xl font-bold text-gray-900 placeholder:text-gray-200 focus:outline-none focus:ring-2 focus:ring-teal-500 focus:border-transparent transition bg-white"
                      />
                    </div>
                    {past?.length === 0 && savedCount === 0 && !success && (
                      <div className="mt-3">
                        <label htmlFor="first-currency" className="block text-sm font-medium text-gray-700 mb-1.5">Your currency</label>
                        <select
                          id="first-currency"
                          aria-describedby="first-currency-note"
                          value={newCurrency ?? currency}
                          onChange={(e) => changeCurrency(e.target.value)}
                          className={inputCls}
                        >
                          {CURRENCIES.map(c => <option key={c} value={c}>{c} ({currencyNames.of(c)})</option>)}
                        </select>
                        <p id="first-currency-note" className="mt-1.5 text-xs text-gray-600">
                          Check this before your first entry. Changing it later does not convert saved amounts.
                        </p>
                      </div>
                    )}
                  </Field>

                  <Field label="Description" from={form.from.description}>
                    <DescriptionInput
                      value={form.description}
                      onChange={(description) => edit({ description })}
                      onPick={pickPast}
                      past={(past ?? []).filter(p => p.type === form.type)}
                      showCategory={canFillCategory}
                    />
                  </Field>

                  <Field label="Category" from={form.from.category}>
                    {suggestions.length > 0 && (
                      <div className="mb-2">
                        <p className="text-xs text-gray-400 mb-1.5">✨ Suggested</p>
                        <div className="flex flex-wrap gap-1.5">
                          {suggestions.map(s => (
                            <button
                              key={s}
                              type="button"
                              onClick={() => setCategory(s)}
                              className={`px-3 py-1 rounded-full text-xs font-medium border transition-colors ${
                                form.category === s
                                  ? 'bg-teal-600 text-white border-teal-600'
                                  : 'bg-teal-50 text-teal-700 border-teal-200 hover:bg-teal-100'
                              }`}
                            >
                              {toTitleCase(s)}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                    <CategoryCombobox
                      value={form.category}
                      onChange={setCategory}
                      categories={[...new Set([form.category, ...categories, ...suggestions].filter(Boolean))]}
                      failed={categoriesFailed}
                      onRetry={loadCategories}
                    />
                    <p role="status" className="text-xs text-gray-600">
                      {looking && !form.category && <span className="block mt-2">Looking for a category…</span>}
                    </p>
                    {/* Savings-visibility nudge: recording a full income and logging
                        investing as a savings-group expense keeps the savings rate
                        and 50/30/20 honest. Only shown for expenses. */}
                    {form.type === 'expense' && (
                      looksLikeSavings(form.category) ? (
                        <p className="mt-2 text-xs text-emerald-600 flex items-start gap-1.5">
                          <span aria-hidden>🐖</span>
                          <span>Tracked as savings — this counts as money saved, not spent, in your savings rate and 50/30/20.</span>
                        </p>
                      ) : (
                        <p className="mt-2 text-xs text-gray-400">
                          Moving money to savings or investments (mutual fund, stocks, a deposit)? Log it under a{' '}
                          <span className="font-medium text-gray-500">savings-group</span> category (savings, mutual fund, stocks) so it counts as saved, not spent.
                        </p>
                      )
                    )}
                  </Field>

                  <Field label="Date & Time" from={form.from.time}>
                    <DateTimePicker
                      value={form.time}
                      onChange={(date) => edit({ time: date })}
                      timezone={tz}
                    />
                  </Field>

                  {/* Submit — dominant */}
                  <button
                    type="submit"
                    disabled={loading || success || !!newCurrency || !form.category.trim()}
                    className="w-full py-3.5 rounded-xl bg-teal-600 text-white font-bold hover:bg-teal-700 active:scale-[0.98] transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2 shadow-lg shadow-teal-200"
                  >
                    {loading ? (
                      <>
                        <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                        Saving…
                      </>
                    ) : (
                      <>
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M12 4v16m8-8H4" />
                        </svg>
                        Add Transaction
                      </>
                    )}
                  </button>
                  <button
                    type="submit"
                    value="another"
                    disabled={loading || success || !!newCurrency || !form.category.trim()}
                    className="w-full py-3 -mt-2 rounded-xl border border-gray-300 text-gray-700 font-semibold hover:bg-gray-50 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    Save and add another
                  </button>
                </form>
              </div>
            </div>

            {/* ── Right: side panel ── */}
            <div className="w-full lg:w-72 shrink-0">
              <SidePanel key={savedCount} />
            </div>

          </div>
        </main>
      </div>
    </>
  );
}

const currencyNames = new Intl.DisplayNames('en', { type: 'currency' });

const inputCls = 'w-full px-3.5 py-2.5 rounded-xl border border-gray-300 text-base focus:outline-none focus:ring-2 focus:ring-teal-500 focus:border-transparent transition bg-white';

/** `from` is who filled the field. Only a value from the line is marked. */
function Field({ label, from, children }) {
  return (
    <div>
      <div className="flex items-center justify-between gap-2 mb-1.5">
        <label className="block text-sm font-medium text-gray-700">{label}</label>
        {(from === 'line' || from === 'ai') && (
          <span className="px-2 text-xs leading-5 font-medium rounded-full bg-teal-50 text-teal-700">
            {from === 'ai' ? 'Filled in by Finan AI' : 'Filled in'}
          </span>
        )}
      </div>
      {children}
    </div>
  );
}
