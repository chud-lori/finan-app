'use client';
import { useEffect, useState, useCallback, useMemo, useRef, Suspense } from 'react';
import dynamic from 'next/dynamic';
import { useRouter, usePathname, useSearchParams } from 'next/navigation';
import Navbar from '@/components/Navbar';
import AuthGuard from '@/components/AuthGuard';
import { getAnalytics, getRangeTransactions, listAllCategories } from '@/lib/api';
import { useFormatAmount } from '@/components/CurrencyContext';
import { SkeletonLine, SkeletonBox } from '@/components/Skeleton';
import Tooltip from '@/components/Tooltip';
import RangeReport from '@/components/RangeReport';
import AnalyticsFilterBar from '@/components/AnalyticsFilterBar';
import TransactionDrilldownModal from '@/components/TransactionDrilldownModal';
import LoadFailed from '@/components/LoadFailed';
import SpendingCalendar from '@/components/SpendingCalendar';
import MoneyFlow from '@/components/MoneyFlow';
import TopMerchants from '@/components/TopMerchants';
import { buildPieData } from '@/lib/pieData';
import {
  parseView, viewToSearch, hasActiveFilters, applyFilters, buildCategoryRows,
  buildMonthlyTotals, buildPeriodStats, periodBounds, isFilteredEmpty, monthIndex,
  savingsRateOf, EMPTY_FILTERS,
} from '@/lib/analyticsFilters';

const DonutChart = dynamic(() => import('@/components/charts/DonutChart'), { ssr: false });
const HBarChart  = dynamic(() => import('@/components/charts/HBarChart'),  { ssr: false });
const VBarChart  = dynamic(() => import('@/components/charts/VBarChart'),  { ssr: false });

const MONTH_LABELS  = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const MONTH_OPTIONS = MONTH_LABELS.map((label, i) => ({ value: i + 1, label }));
const PIE_COLORS    = [
  '#6366f1','#f43f5e','#10b981','#f59e0b','#3b82f6','#a855f7',
  '#ec4899','#14b8a6','#f97316','#84cc16','#06b6d4','#8b5cf6',
  '#ef4444','#22d3ee','#d946ef',
];

// ─── "So What?" insight ───────────────────────────────────────────────────────
function SoWhatInsight({ categories, onCategoryClick }) {
  const formatAmount = useFormatAmount();
  if (!categories?.length) return null;
  const grandTotal = categories.reduce((s, c) => s + c.total, 0);
  if (!grandTotal) return null;

  // Find category with highest combined spend-share + frequency score
  const maxCount   = Math.max(...categories.map(c => c.count));
  const topProblem = categories.reduce((best, c) => {
    const share    = c.total / grandTotal;
    const freqNorm = maxCount > 0 ? c.count / maxCount : 0;
    const score    = share * 0.6 + freqNorm * 0.4;
    return !best || score > best.score
      ? { ...c, score, sharePct: Math.round(share * 100) }
      : best;
  }, null);

  if (!topProblem) return null;

  const savingIfReduce20 = Math.round(topProblem.total * 0.2);
  const isFrequent       = topProblem.count >= 8;

  return (
    <div className="bg-amber-50 border border-amber-200 rounded-2xl p-5 flex gap-4">
      <div className="shrink-0 w-8 h-8 rounded-full bg-amber-100 flex items-center justify-center text-base">
        💡
      </div>
      <div className="flex-1 space-y-2.5">
        <p className="text-xs font-semibold text-amber-700 uppercase tracking-wide">Insight</p>
        <div>
          <p className="text-xs text-amber-600 font-medium mb-0.5">Top concern</p>
          <p className="text-sm text-gray-800 leading-relaxed">
            <span className="font-semibold capitalize">{topProblem.category}</span> is{' '}
            <span className="font-semibold">{topProblem.sharePct}%</span> of your spending
            {isFrequent
              ? <> and <span className="font-semibold">very frequent</span> ({topProblem.count} transactions)</>
              : <> ({topProblem.count} transactions)</>
            }
          </p>
        </div>
        <div className="border-t border-amber-200 pt-2.5">
          <p className="text-xs text-amber-600 font-medium mb-0.5">Suggestion</p>
          <p className="text-sm text-gray-800">
            Cut{' '}
            <button
              onClick={() => onCategoryClick?.(topProblem.category)}
              className="font-semibold capitalize underline decoration-dotted hover:text-teal-700 transition-colors"
            >{topProblem.category}</button>{' '}by 20%
            {' → '}
            save <span className="font-semibold text-emerald-700">{formatAmount(savingIfReduce20)}</span>/month
          </p>
        </div>
      </div>
    </div>
  );
}

// ─── Delta badge ──────────────────────────────────────────────────────────────
function DeltaBadge({ delta }) {
  if (delta == null) return <span className="text-xs text-gray-300">—</span>;
  const spike = Math.abs(delta) >= 30;
  const up    = delta > 0;
  return (
    <span className={`inline-flex items-center gap-0.5 text-xs font-semibold ${
      up ? 'text-rose-600' : 'text-emerald-600'
    }`}>
      {up ? '↑' : '↓'}{Math.abs(delta)}%
      {spike && (
        <Tooltip
          text={`Large ${up ? 'increase' : 'decrease'} — ${Math.abs(delta)}% change vs reference period.`}
          trigger={<span className="text-amber-500 cursor-help">⚠</span>}
          align="left"
          fixed
        />
      )}
    </span>
  );
}

// ─── Filtered-empty state ─────────────────────────────────────────────────────
function FilteredEmptyState({ onClear }) {
  return (
    <div className="bg-white rounded-2xl border border-gray-200 shadow-sm text-center py-12 px-4">
      <div className="text-4xl mb-3">🔍</div>
      <p className="text-sm font-semibold text-gray-700 mb-1">No transactions match these filters</p>
      <p className="text-xs text-gray-400 mb-4">Nothing in this period fits the current combination.</p>
      <button
        onClick={onClear}
        className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-teal-600 text-white hover:bg-teal-700 transition-colors"
      >
        Clear all filters
      </button>
    </div>
  );
}

// ─── Category section ─────────────────────────────────────────────────────────
function CategorySection({ categories, showAvg, compareMode, compCategories, onCategoryClick, kind = 'expense', filtersActive, onClearFilters }) {
  const formatAmount = useFormatAmount();
  if (!categories?.length) {
    // A filter combination that matches nothing gets an explicit way out, not a blank chart.
    if (filtersActive) return <FilteredEmptyState onClear={onClearFilters} />;
    return (
      <div className="text-center py-10 text-gray-400 text-sm">
        No {kind} transactions in this period.
      </div>
    );
  }

  const grandTotal  = categories.reduce((s, c) => s + c.total, 0);
  const pieData     = buildPieData(categories);
  const pieColors   = pieData.map((d, i) => (d.other ? '#9ca3af' : PIE_COLORS[i % PIE_COLORS.length]));

  // "Other (n)" is a roll-up, not a category — it drills into every category it folds in.
  const onSliceClick = onCategoryClick
    ? (name) => {
        const slice = pieData.find(d => d.name === name);
        if (!slice) return;
        if (slice.other) onCategoryClick(slice.members ?? [], slice.name);
        else onCategoryClick(name);
      }
    : undefined;

  // Full name only — the chart elides the axis tick. Truncating here too would
  // hand a clipped string to the drill-down, which then matches nothing.
  const barData     = categories.slice(0, 10).map(c => ({
    name:  c.category,
    full:  c.category,
    Value: showAvg ? c.avgMonthly : c.total,
  }));

  // Build lookup for comparison categories keyed by category name
  const compMap = {};
  (compCategories || []).forEach(c => { compMap[c.category] = c; });

  const getDelta = (cat) => {
    if (compareMode === 'none') return null;
    if (compareMode === 'last_month') {
      const prev = compMap[cat.category]?.total;
      if (!prev) return null;
      return Math.round(((cat.total - prev) / prev) * 100);
    }
    if (compareMode === 'average') {
      const avg = compMap[cat.category]?.avgMonthly;
      if (!avg) return null;
      return Math.round(((cat.total - avg) / avg) * 100);
    }
    return null;
  };

  const showCompare = compareMode !== 'none';
  const compLabel   = compareMode === 'last_month' ? 'Last Mo.' : 'Avg';

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <ChartCard title={kind === 'income' ? 'Income breakdown' : 'Spending breakdown'} hint="Click a slice to see transactions">
          <DonutChart data={pieData} colors={pieColors} onSliceClick={onSliceClick} />
          {/* Legend doubles as the tap target for slices too thin to hit on a phone,
              and carries the share — a 1% slice is unreadable in the donut but
              still legible here. */}
          <div className="flex flex-wrap gap-x-4 gap-y-1.5 mt-3">
            {pieData.map((d, i) => {
              const dot   = <span className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ background: pieColors[i] }} />;
              const share = grandTotal > 0 && (
                <span className="text-gray-400 tabular-nums flex-shrink-0">{d.pct}%</span>
              );
              return (
                <button
                  key={d.name}
                  onClick={() => onSliceClick?.(d.name)}
                  title={d.name}
                  className="flex items-center gap-1.5 text-xs text-gray-600 max-w-full min-h-[24px] hover:text-teal-700 transition-colors"
                >
                  {dot}
                  <span className="truncate min-w-0">{d.name}</span>
                  {share}
                </button>
              );
            })}
          </div>
        </ChartCard>

        <ChartCard
          title={showAvg
            ? `Avg monthly ${kind === 'income' ? 'income' : 'spend'} per category`
            : `${kind === 'income' ? 'Income' : 'Spend'} per category`}
          hint="Click a bar to see transactions"
        >
          <HBarChart data={barData} color="#6366f1" onBarClick={onCategoryClick} />
        </ChartCard>
      </div>

      <ChartCard title="Category details">
        {/* ── Mobile: one stacked row per category. A 4-column money table cannot fit
               390px without either colliding the values or clipping a column
               mid-number, which reads as a rendering bug rather than "swipe me". ── */}
        <ul className="sm:hidden divide-y divide-gray-100">
          {categories.map((c, i) => {
            const share = grandTotal > 0 ? Math.round((c.total / grandTotal) * 100) : 0;
            const delta = getDelta(c);
            return (
              <li key={c.category} className="py-2.5">
                <div className="flex items-baseline justify-between gap-2">
                  <button
                    onClick={() => onCategoryClick?.(c.category)}
                    className="flex items-center gap-2 min-w-0 text-left"
                    title="View transactions in this category"
                  >
                    <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ background: PIE_COLORS[i % PIE_COLORS.length] }} />
                    <span className="font-medium text-gray-700 capitalize truncate">{c.category}</span>
                  </button>
                  <span className={`text-sm font-semibold tabular-nums shrink-0 ${kind === 'income' ? 'text-emerald-700' : 'text-rose-600'}`}>{formatAmount(c.total)}</span>
                </div>
                <div className="flex items-center gap-2 mt-1 pl-4">
                  <div className="flex-1 bg-gray-100 rounded-full h-1.5 overflow-hidden">
                    <div className="h-1.5 rounded-full" style={{ width: `${share}%`, background: PIE_COLORS[i % PIE_COLORS.length] }} />
                  </div>
                  <span className="text-xs text-gray-500 tabular-nums shrink-0">{share}%</span>
                </div>
                <p className="text-xs text-gray-400 mt-1 pl-4 flex items-center gap-2 flex-wrap">
                  {showAvg
                    ? <span>{formatAmount(c.avgMonthly)}/mo · {c.activeMonths} active {c.activeMonths === 1 ? 'month' : 'months'}</span>
                    : <span>{c.count} {c.count === 1 ? 'transaction' : 'transactions'}</span>}
                  {showCompare && delta !== null && (
                    <span className="inline-flex items-center gap-1">vs {compLabel} <DeltaBadge delta={delta} /></span>
                  )}
                </p>
              </li>
            );
          })}
        </ul>

        {/* ── sm+ : full table, still scrollable with a pinned Category column ── */}
        <div className="hidden sm:block overflow-x-auto scroll-x-hint -mx-5 px-5">
          <table className="w-full min-w-[440px] text-sm">
            <thead>
              <tr className="text-xs text-gray-500 uppercase tracking-wide border-b border-gray-100">
                <th className="sticky left-0 z-10 bg-white py-2 pr-4 text-left font-medium whitespace-nowrap">Category</th>
                <th className="py-2 px-3 text-right font-medium whitespace-nowrap">Total</th>
                {showAvg  && (
                  <th className="py-2 px-3 text-right font-medium whitespace-nowrap">
                    <span className="inline-flex items-center gap-1 justify-end">
                      Avg / Mo.
                      <Tooltip text="Average monthly spend in this category, counted only across months where you had activity." position="top" align="right" fixed />
                    </span>
                  </th>
                )}
                {showAvg  && <th className="py-2 px-3 text-right font-medium whitespace-nowrap hidden sm:table-cell">
                  <span className="inline-flex items-center gap-1 justify-end">
                    Months
                    <Tooltip text="Number of months in this year where you had at least one transaction in this category." position="top" align="right" fixed />
                  </span>
                </th>}
                {!showAvg && (
                  <th className="py-2 px-3 text-right font-medium whitespace-nowrap">
                    <span className="inline-flex items-center gap-1 justify-end">
                      Txns
                      <Tooltip text="Number of individual transactions in this category during the selected period." position="top" align="right" fixed />
                    </span>
                  </th>
                )}
                {showCompare && (
                  <th className="py-2 px-3 text-right font-medium whitespace-nowrap">
                    <span className="inline-flex items-center gap-1 justify-end">
                      vs {compLabel}
                      <Tooltip text={compareMode === 'last_month' ? 'Change vs the previous month. Red = spending more, green = spending less.' : 'Change vs your average monthly spend this year.'} position="top" align="right" fixed />
                    </span>
                  </th>
                )}
                <th className="py-2 pl-3 text-right font-medium whitespace-nowrap">
                  <span className="inline-flex items-center gap-1 justify-end">
                    Share
                    <Tooltip text="What percentage of your total spending this category represents." position="top" align="right" fixed />
                  </span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {categories.map((c, i) => {
                const share = grandTotal > 0 ? Math.round((c.total / grandTotal) * 100) : 0;
                const delta = getDelta(c);
                return (
                  <tr key={c.category} className="group hover:bg-gray-50">
                    <td className="sticky left-0 z-10 bg-white group-hover:bg-gray-50 py-2 pr-4">
                      <div className="flex items-center gap-2">
                        <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ background: PIE_COLORS[i % PIE_COLORS.length] }} />
                        <button
                          onClick={() => onCategoryClick?.(c.category)}
                          className="font-medium text-gray-700 capitalize hover:text-teal-600 hover:underline decoration-dotted transition-colors text-left"
                          title="View transactions in this category"
                        >
                          {c.category}
                        </button>
                      </div>
                    </td>
                    <td className={`py-2 px-3 text-right tabular-nums whitespace-nowrap ${kind === 'income' ? 'text-emerald-700' : 'text-rose-600'}`}>{formatAmount(c.total)}</td>
                    {showAvg  && <td className="py-2 px-3 text-right text-gray-600 tabular-nums whitespace-nowrap">{formatAmount(c.avgMonthly)}</td>}
                    {showAvg  && <td className="py-2 px-3 text-right text-gray-500 tabular-nums hidden sm:table-cell">{c.activeMonths}</td>}
                    {!showAvg && <td className="py-2 px-3 text-right text-gray-500 tabular-nums">{c.count}</td>}
                    {showCompare && (
                      <td className="py-2 px-3 text-right whitespace-nowrap"><DeltaBadge delta={delta} /></td>
                    )}
                    <td className="py-2 pl-3 text-right">
                      <div className="flex items-center justify-end gap-2">
                        <div className="w-14 bg-gray-100 rounded-full h-1.5 overflow-hidden hidden sm:block">
                          <div className="h-1.5 rounded-full" style={{ width: `${share}%`, background: PIE_COLORS[i % PIE_COLORS.length] }} />
                        </div>
                        <span className="text-xs text-gray-500 w-8 text-right">{share}%</span>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </ChartCard>
    </div>
  );
}

// ─── Main page ────────────────────────────────────────────────────────────────
function AnalyticsPageInner() {
  const formatAmount = useFormatAmount();
  const router       = useRouter();
  const pathname     = usePathname();
  const searchParams = useSearchParams();
  const now = new Date();

  // The URL is the restore point for the whole view — period + filters.
  const initial = parseView(searchParams, {
    tab: 'Monthly', year: now.getFullYear(), month: now.getMonth() + 1,
  });
  const [tab,   setTab]   = useState(initial.tab);
  const [year,  setYear]  = useState(initial.year);
  const [month, setMonth] = useState(initial.month);
  const [filters, setFilters] = useState(initial.filters);
  const [data,  setData]  = useState(null);
  const [loading, setLoading] = useState(true);
  const [error,   setError]   = useState('');

  const [availableYears, setAvailableYears] = useState([now.getFullYear()]);

  // Comparison
  const [compareMode, setCompareMode]   = useState('none'); // 'none' | 'last_month' | 'average'
  const [compData,    setCompData]      = useState(null);
  const [loadingComp, setLoadingComp]   = useState(false);

  // Drill-down modal — one surface for month bars, donut slices, category bars
  // and calendar days.
  const [drilldown,        setDrilldown]        = useState(null); // { title, subtitle, category? }
  const [drilldownTxns,    setDrilldownTxns]    = useState([]);
  const [loadingDrilldown, setLoadingDrilldown] = useState(false);

  // Client-side filtering works off the period's own transactions, fetched
  // lazily — an unfiltered visit costs exactly what it always did.
  const [periodTxns,  setPeriodTxns]  = useState(null);
  const [txnsLoading, setTxnsLoading] = useState(false);
  const [groupOf,     setGroupOf]     = useState(null); // lowercased category name → group; null = not loaded
  const [txnsFailed,  setTxnsFailed]  = useState(false);
  const [groupFailed, setGroupFailed] = useState(false);
  const [filterAttempt, setFilterAttempt] = useState(0);

  const filtersActive = hasActiveFilters(filters);
  const periodKey     = `${tab}:${year}:${tab === 'Monthly' ? month : 'all'}`;
  const txnsCache     = useRef({ key: null, promise: null });

  const loadPeriodTxns = useCallback(() => {
    if (txnsCache.current.key !== periodKey) {
      const [start, end] = periodBounds(tab, year, month);
      txnsCache.current = {
        key: periodKey,
        promise: getRangeTransactions(start, end)
          .then(res => res.data?.transactions ?? [])
          .catch(err => {
            if (txnsCache.current.key === periodKey) txnsCache.current = { key: null, promise: null };
            throw err;
          }),
      };
    }
    return txnsCache.current.promise;
  }, [periodKey, tab, year, month]);

  // Keep the URL in sync so a filtered view survives a refresh and can be shared.
  useEffect(() => {
    const qs = viewToSearch({ tab, year, month, filters });
    router.replace(`${pathname}?${qs}`, { scroll: false });
  }, [tab, year, month, filters, router, pathname]);

  // A reply for a dialog that was replaced, or for a period that was left, is dropped.
  const latestDrilldown = useRef(0);
  useEffect(() => {
    latestDrilldown.current++;
    setPeriodTxns(null);
    setDrilldown(null);
  }, [periodKey]);

  useEffect(() => {
    // Clearing a filter mid-fetch must land the spinner — the in-flight `.then`
    // is cancelled and will never turn it off itself.
    setTxnsFailed(false);
    if (tab === 'Range' || !filtersActive) { setTxnsLoading(false); return; }
    let cancelled = false;
    setTxnsLoading(true);
    loadPeriodTxns().then(txns => {
      if (cancelled) return;
      setPeriodTxns(txns);
      setTxnsLoading(false);
    }).catch(() => {
      if (cancelled) return;
      setTxnsFailed(true);
      setTxnsLoading(false);
    });
    return () => { cancelled = true; };
  }, [tab, filtersActive, loadPeriodTxns, filterAttempt]);

  // Group lookup is only needed once a group filter is in play.
  useEffect(() => {
    setGroupFailed(false);
    if (!filters.group || groupOf) return;
    listAllCategories()
      .then(res => {
        const map = {};
        (res.data?.categories ?? []).forEach(c => { map[String(c.name).toLowerCase()] = c.group || 'other'; });
        setGroupOf(map);
      })
      .catch(() => setGroupFailed(true));
  }, [filters.group, groupOf, filterAttempt]);

  // Filtering by group before the lookup lands would bucket everything as
  // "other" and flash a false empty state.
  const groupPending = !!filters.group && !groupOf;

  const latestLoad = useRef(0);
  const load = useCallback(async () => {
    const thisLoad = ++latestLoad.current;
    setError('');
    // Range mode does its own fetching inside <RangeReport/>.
    if (tab === 'Range') { setLoading(false); return; }
    setLoading(true);
    try {
      const m   = tab === 'Monthly' ? month : null;
      const res = await getAnalytics(year, m);
      if (thisLoad !== latestLoad.current) return;
      setData(res.data);
      if (res.data?.availableYears?.length) {
        setAvailableYears(res.data.availableYears);
      }
    } catch (err) {
      if (thisLoad === latestLoad.current) setError(err.message);
    } finally {
      if (thisLoad === latestLoad.current) setLoading(false);
    }
  }, [tab, year, month]);

  useEffect(() => { load(); }, [load]);

  // Fetch comparison data when mode changes
  useEffect(() => {
    setCompData(null);
    setLoadingComp(false);
    if (tab !== 'Monthly' || compareMode === 'none') return;
    let cancelled = false;
    setLoadingComp(true);
    let req;
    if (compareMode === 'last_month') {
      const pm = month === 1 ? 12 : month - 1;
      const py = month === 1 ? year - 1 : year;
      req = getAnalytics(py, pm);
    } else {
      // 'average': fetch full year so avgMonthly is computed across all months
      req = getAnalytics(year, null);
    }
    req
      .then(res => { if (!cancelled) setCompData(res.data); })
      .catch(() => {})
      .finally(() => { if (!cancelled) setLoadingComp(false); });
    return () => { cancelled = true; };
  }, [compareMode, tab, month, year]);

  // Reset comparison when switching tab
  useEffect(() => { setCompareMode('none'); }, [tab]);

  // Filters recompute the charts from the raw period transactions; without them
  // the server payload is used untouched.
  const filteredTxns = useMemo(
    () => (filtersActive && periodTxns && !groupPending ? applyFilters(periodTxns, filters, groupOf ?? {}) : null),
    [filtersActive, periodTxns, filters, groupOf, groupPending],
  );

  // Filtered numbers are only ready once `filteredTxns` exists; until then the
  // page must show the skeleton, not the unfiltered server payload under chips.
  const filteredView   = !!filteredTxns;
  const filterPending  = filtersActive && !filteredView;
  const filterFailed   = filtersActive && (txnsFailed || (groupPending && groupFailed));

  // A group/category/amount filter can leave income only — deriving the chart
  // kind from `filters.type` alone would render an empty expense breakdown.
  const kind = useMemo(() => {
    if (filters.type) return filters.type;
    if (filteredTxns?.length && !filteredTxns.some(t => t.type === 'expense')) return 'income';
    return 'expense';
  }, [filters.type, filteredTxns]);

  const viewCategories = filteredTxns ? buildCategoryRows(filteredTxns, kind) : data?.categories;
  const viewMonthly    = filteredTxns ? buildMonthlyTotals(filteredTxns)      : data?.monthly;
  const viewStats      = filteredTxns ? buildPeriodStats(filteredTxns)        : data?.monthStats;

  // Filtered figures keep their own label so a subset is never read as the period.
  const flabel = (base) => (filteredView ? `${base} (filtered)` : base);

  const monthlyBars = viewMonthly?.map(m => ({
    name:    MONTH_LABELS[m.month - 1],
    Income:  m.income,
    Expense: m.expense,
  })) ?? [];

  const ms          = viewStats;
  const savingsRate = savingsRateOf(ms, filters);
  const yearTotals  = {
    income:  viewMonthly?.reduce((s, m) => s + m.income,  0) ?? 0,
    expense: viewMonthly?.reduce((s, m) => s + m.expense, 0) ?? 0,
  };

  // For 'average' mode, compCategories come from the yearly fetch
  const compCategories = compareMode === 'none' ? null : compData?.categories ?? null;

  const periodLabel = tab === 'Monthly' ? `${MONTH_LABELS[month - 1]} ${year}` : String(year);

  // Options stay stable while filtering: the server list (expense) plus anything
  // the raw period payload turned up (income categories, once loaded).
  const filterCategoryOptions = useMemo(() => {
    const seen = new Set();
    (data?.categories ?? []).forEach(c => seen.add(c.category));
    (periodTxns ?? []).forEach(t => { if (t.category) seen.add(t.category); });
    return [...seen].sort((a, b) => a.localeCompare(b));
  }, [data, periodTxns]);

  // Donut slice / category bar / list row → that category's transactions for the period.
  // `rawCat` is one category, or the list a roll-up slice stands for (with its label).
  const handleCategoryClick = useCallback(async (rawCat, rollupLabel) => {
    const names = (Array.isArray(rawCat) ? rawCat : [rawCat])
      .map(c => String(c ?? '').trim().toLowerCase())
      .filter(Boolean);
    if (!names.length) return;
    const wanted = new Set(names);
    // A roll-up has no single category, so it gets no "open in dashboard" link.
    setDrilldown({
      title:    `Transactions — ${rollupLabel ?? rawCat}`,
      subtitle: periodLabel,
      category: rollupLabel ? null : String(rawCat).trim(),
    });
    setDrilldownTxns([]);
    setLoadingDrilldown(true);
    const opened = ++latestDrilldown.current;
    try {
      const txns = periodTxns ?? await loadPeriodTxns();
      if (opened !== latestDrilldown.current) return;
      if (!periodTxns) setPeriodTxns(txns);
      setDrilldownTxns(
        applyFilters(txns, filters, groupOf ?? {})
          .filter(t => t.type === kind && wanted.has(String(t.category ?? '').toLowerCase()))
          .sort((a, b) => new Date(b.time) - new Date(a.time)),
      );
    } catch {
      if (opened === latestDrilldown.current) setDrilldown(d => d && { ...d, failed: true });
    } finally {
      if (opened === latestDrilldown.current) setLoadingDrilldown(false);
    }
  }, [periodTxns, loadPeriodTxns, filters, groupOf, periodLabel, kind, setDrilldown, setDrilldownTxns, setLoadingDrilldown]);

  // Merchant row → that merchant's own transactions. The card hands back the
  // ids the server grouped, so the drill-down never re-derives a merchant key
  // the backend owns.
  const handleMerchantClick = useCallback(async ({ label, txIds }) => {
    const wanted = new Set(txIds);
    setDrilldown({ title: `Transactions — ${label}`, subtitle: periodLabel });
    setDrilldownTxns([]);
    setLoadingDrilldown(true);
    const opened = ++latestDrilldown.current;
    try {
      const txns = periodTxns ?? await loadPeriodTxns();
      if (opened !== latestDrilldown.current) return;
      if (!periodTxns) setPeriodTxns(txns);
      setDrilldownTxns(
        txns
          .filter(t => wanted.has(String(t.id ?? t._id)))
          .sort((a, b) => new Date(b.time) - new Date(a.time)),
      );
    } catch {
      if (opened === latestDrilldown.current) setDrilldown(d => d && { ...d, failed: true });
    } finally {
      if (opened === latestDrilldown.current) setLoadingDrilldown(false);
    }
  }, [periodTxns, loadPeriodTxns, periodLabel, setDrilldown, setDrilldownTxns, setLoadingDrilldown]);

  // Yearly bar click → that month's transactions
  const handleBarClick = async (label) => {
    const mIdx = MONTH_LABELS.indexOf(label);
    if (mIdx === -1) return;
    const monthStr = `${year}-${String(mIdx + 1).padStart(2, '0')}`;
    setDrilldown({ title: `Transactions — ${label} ${year}`, monthStr });
    setDrilldownTxns([]);
    setLoadingDrilldown(true);
    const opened = ++latestDrilldown.current;
    try {
      // Both paths read the same uncapped period set, so the count in the modal
      // does not change just because a filter is on.
      const txns = periodTxns ?? await loadPeriodTxns();
      if (opened !== latestDrilldown.current) return;
      if (!periodTxns) setPeriodTxns(txns);
      const inMonth = (filtersActive ? applyFilters(txns, filters, groupOf ?? {}) : txns)
        .filter(t => monthIndex(t) === mIdx)
        .sort((a, b) => new Date(b.time) - new Date(a.time));
      setDrilldownTxns(inMonth);
    } catch {
      if (opened === latestDrilldown.current) setDrilldown(d => d && { ...d, failed: true });
    } finally {
      if (opened === latestDrilldown.current) setLoadingDrilldown(false);
    }
  };

  // Calendar day tap → the calendar already carries the day's rows, so this
  // opens the same modal without a fetch.
  const handleDayClick = ({ label, txns, total }) => {
    latestDrilldown.current++;
    setDrilldown({ title: `Transactions — ${label}`, subtitle: total > 0 ? formatAmount(total) : 'No spending' });
    setDrilldownTxns(txns ?? []);
    setLoadingDrilldown(false);
  };

  const clearFilters = useCallback(() => setFilters({ ...EMPTY_FILTERS }), []);
  const noResults    = !!filteredTxns && isFilteredEmpty(filters, filteredTxns);

  const drilldownDashboardHref = drilldown?.category
    ? `/dashboard?category=${encodeURIComponent(drilldown.category)}&month=${
        tab === 'Monthly'
          ? `${year}-${String(month).padStart(2, '0')}`
          : `${year}-${String(now.getMonth() + 1).padStart(2, '0')}`}`
    : null;

  return (
    <AuthGuard>
      <div className="min-h-screen bg-gray-50">
        <Navbar />
        <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 pb-24 md:pb-6">

          {/* Header + tabs */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
            <div>
              <h1 className="text-xl font-bold text-gray-900">Analytics</h1>
              <p className="text-sm text-gray-500">Detailed breakdown of your income &amp; expenses</p>
            </div>
            <div className="flex gap-1 bg-gray-100 p-1 rounded-xl self-start sm:self-auto">
              {['Monthly', 'Yearly', 'Range'].map(t => (
                <button
                  key={t}
                  onClick={() => setTab(t)}
                  className={`px-4 py-1.5 rounded-lg text-sm font-medium transition-all ${
                    tab === t ? 'bg-white text-teal-700 shadow-sm' : 'text-gray-600 hover:text-gray-900'
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>

          {/* Period selectors (hidden in Range mode — RangeReport has its own) */}
          {tab !== 'Range' && (
          <div className="mb-6 space-y-3">
            <div className="flex items-center gap-2">
              <button
                onClick={() => setYear(y => y - 1)}
                disabled={year <= Math.min(...availableYears)}
                className="w-8 h-8 flex items-center justify-center rounded-lg border border-gray-200 bg-white text-gray-500 hover:bg-gray-50 hover:text-gray-800 transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
                aria-label="Previous year"
              >‹</button>
              <span className="text-base font-semibold text-gray-800 w-12 text-center tabular-nums">{year}</span>
              <button
                onClick={() => setYear(y => y + 1)}
                disabled={year >= Math.max(...availableYears)}
                className="w-8 h-8 flex items-center justify-center rounded-lg border border-gray-200 bg-white text-gray-500 hover:bg-gray-50 hover:text-gray-800 transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
                aria-label="Next year"
              >›</button>
            </div>

            {tab === 'Monthly' && (
              <div className="flex flex-wrap gap-1.5">
                {MONTH_OPTIONS.map(o => (
                  <button
                    key={o.value}
                    onClick={() => setMonth(o.value)}
                    className={`px-3 py-1 rounded-lg text-sm font-medium transition-all ${
                      month === o.value
                        ? 'bg-teal-600 text-white shadow-sm'
                        : 'bg-white border border-gray-200 text-gray-600 hover:border-teal-300 hover:text-teal-700'
                    }`}
                  >
                    {o.label}
                  </button>
                ))}
              </div>
            )}
          </div>
          )}

          {tab !== 'Range' && (
            <div className="mb-5">
              <AnalyticsFilterBar
                filters={filters}
                categories={filterCategoryOptions}
                onChange={setFilters}
                loading={txnsLoading || groupPending}
              />
            </div>
          )}

          {tab === 'Range' ? (
            <RangeReport />
          ) : !loading && (error || filterFailed) ? (
            <div className="rounded-2xl border border-gray-200 bg-white shadow-sm">
              <LoadFailed onRetry={() => { if (error) load(); if (filterFailed) setFilterAttempt(n => n + 1); }} />
            </div>
          ) : loading || filterPending ? (
            <div className="space-y-5">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                {[0,1,2,3].map(i => (
                  <div key={i} className="bg-white rounded-2xl border border-gray-200 p-4">
                    <SkeletonLine className="h-3 w-16 mb-2" />
                    <SkeletonLine className="h-5 w-24" />
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="bg-white rounded-2xl border border-gray-200 p-5">
                  <SkeletonLine className="h-4 w-32 mb-4" />
                  <SkeletonBox className="h-48 w-48 rounded-full mx-auto" />
                </div>
                <div className="bg-white rounded-2xl border border-gray-200 p-5">
                  <SkeletonLine className="h-4 w-40 mb-4" />
                  {[0,1,2,3,4].map(i => (
                    <div key={i} className="flex gap-3 mb-3">
                      <SkeletonLine className="h-5 w-24 flex-shrink-0" />
                      <SkeletonLine className="h-5 flex-1" />
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <>
              {/* ══ MONTHLY TAB ══ */}
              {tab === 'Monthly' && (
                <div className="space-y-5">
                  {/* Summary cards */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                    <SummaryCard label={flabel('Income')}  value={formatAmount(ms?.income  ?? 0)} color="emerald" />
                    <SummaryCard label={flabel('Expense')} value={formatAmount(ms?.expense ?? 0)} color="rose" />
                    <SummaryCard
                      label={flabel('Net')}
                      value={formatAmount((ms?.income ?? 0) - (ms?.expense ?? 0))}
                      color={(ms?.income ?? 0) >= (ms?.expense ?? 0) ? 'emerald' : 'rose'}
                    />
                    <SummaryCard
                      label="Savings rate"
                      value={savingsRate == null ? '—' : `${savingsRate}%`}
                      color={savingsRate == null || savingsRate >= 0 ? 'teal' : 'rose'}
                      tip={filteredView ? SUPPRESSED_RATE_TIP : undefined}
                    />
                  </div>

                  {/* "So What?" insight — only when there's expense data */}
                  {viewCategories?.length > 0 && kind === 'expense' && (
                    <SoWhatInsight categories={viewCategories} onCategoryClick={handleCategoryClick} />
                  )}

                  {/* Whole-period only: over a filtered subset the surplus is
                       whatever the filter left behind, not what you kept. Same
                       reason the savings rate is suppressed. */}
                  {!filtersActive && (
                    <ChartCard
                      title={`Money flow — ${MONTH_LABELS[month - 1]} ${year}`}
                      hint="Income → group → category. Tap a category to see its transactions"
                    >
                      <MoneyFlow
                        categories={data?.categories}
                        income={ms?.income}
                        expense={ms?.expense}
                        periodLabel={`${MONTH_LABELS[month - 1]} ${year}`}
                        onCategoryClick={handleCategoryClick}
                      />
                    </ChartCard>
                  )}

                  <ChartCard
                    title={`Spending calendar — ${MONTH_LABELS[month - 1]} ${year}`}
                    hint="Tap a day to see its transactions"
                  >
                    <SpendingCalendar year={year} month={month} onDayClick={handleDayClick} />
                  </ChartCard>

                  {/* Comparison toolbar — hidden while filtered: the reference
                       payload is unfiltered, so the deltas would not match. */}
                  {viewCategories?.length > 0 && !filtersActive && (
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-medium text-gray-500 mr-1">Compare:</span>
                      <Tooltip text="Show how each category changed vs a reference period. Positive % = spending more, negative % = spending less." align="left" fixed />
                      {[
                        { value: 'none',       label: 'None',          tip: null },
                        { value: 'last_month', label: 'vs Last Month', tip: 'Show how much each category changed compared to the previous month.' },
                        { value: 'average',    label: 'vs My Average', tip: 'Show how each category compares to your average monthly spending for this year.' },
                      ].map(opt => (
                        <button
                          key={opt.value}
                          onClick={() => setCompareMode(opt.value)}
                          className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-medium border transition-all ${
                            compareMode === opt.value
                              ? 'bg-teal-600 text-white border-teal-600'
                              : 'bg-white border-gray-200 text-gray-600 hover:border-teal-300 hover:text-teal-700'
                          }`}
                          title={opt.tip ?? undefined}
                        >
                          {opt.label}
                          {compareMode === opt.value && loadingComp && (
                            <span className="w-2.5 h-2.5 border border-current border-t-transparent rounded-full animate-spin" />
                          )}
                        </button>
                      ))}

                      {compareMode !== 'none' && compCategories && (
                        <span className="text-xs text-gray-400 ml-1">
                          {compareMode === 'last_month'
                            ? `← ${MONTH_LABELS[month === 1 ? 11 : month - 2]} ${month === 1 ? year - 1 : year}`
                            : `← avg of ${year}`
                          }
                        </span>
                      )}
                    </div>
                  )}

                  <SectionHeading>Category breakdown — {MONTH_LABELS[month - 1]} {year}</SectionHeading>
                  <CategorySection
                    categories={viewCategories}
                    showAvg={false}
                    compareMode={filtersActive ? 'none' : compareMode}
                    compCategories={compCategories}
                    onCategoryClick={handleCategoryClick}
                    kind={kind}
                    filtersActive={filtersActive}
                    onClearFilters={clearFilters}
                  />

                  {/* Merchants come from the server's own grouping of the whole
                       period, so the card is hidden while filters are on rather
                       than shown against numbers it does not match. */}
                  {!filtersActive && (
                    <>
                      <SectionHeading>Merchants — {MONTH_LABELS[month - 1]} {year}</SectionHeading>
                      <ChartCard title="Top merchants" hint="Tap a merchant to see its transactions">
                        <TopMerchants year={year} month={month} onMerchantClick={handleMerchantClick} />
                      </ChartCard>
                    </>
                  )}
                </div>
              )}

              {/* ══ YEARLY TAB ══ */}
              {tab === 'Yearly' && (
                <div className="space-y-5">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                    <SummaryCard label={flabel('Total Income')}  value={formatAmount(yearTotals.income)}  color="emerald" />
                    <SummaryCard label={flabel('Total Expense')} value={formatAmount(yearTotals.expense)} color="rose" />
                    <SummaryCard
                      label={flabel('Net')}
                      value={formatAmount(yearTotals.income - yearTotals.expense)}
                      color={yearTotals.income >= yearTotals.expense ? 'emerald' : 'rose'}
                    />
                    <SummaryCard
                      label={flabel('Avg monthly expense')}
                      value={formatAmount(Math.round(yearTotals.expense / 12))}
                      color="teal"
                    />
                  </div>

                  {noResults ? <FilteredEmptyState onClear={clearFilters} /> : (<>
                  <ChartCard title={`Monthly income vs expense — ${year}`} hint="Click a bar to see transactions">
                    {/* Twelve months in 320px leaves ~20px per month — labels drop out
                        and the bars are too narrow to tap. Scroll instead. */}
                    <div className="overflow-x-auto scroll-x-hint -mx-5 px-5 sm:mx-0 sm:px-0">
                      <div className="min-w-[560px] sm:min-w-0">
                        <VBarChart
                          data={monthlyBars}
                          bars={[
                            { key: 'Income',  color: '#10b981' },
                            { key: 'Expense', color: '#f43f5e' },
                          ]}
                          height={300}
                          onBarClick={handleBarClick}
                        />
                      </div>
                    </div>
                  </ChartCard>

                  <ChartCard title="Month-by-month breakdown">
                    {/* ── Mobile: Net leads, income/expense as a subline. Three IDR
                           columns plus a month label do not fit 390px. ── */}
                    <ul className="sm:hidden divide-y divide-gray-100">
                      {monthlyBars.map(m => {
                        const net     = m.Income - m.Expense;
                        const hasData = m.Income > 0 || m.Expense > 0;
                        return (
                          <li key={m.name} className={`py-2.5 ${hasData ? '' : 'opacity-50'}`}>
                            <div className="flex items-baseline justify-between gap-2">
                              <span className="font-medium text-gray-700">{m.name}</span>
                              <span className={`text-sm font-semibold tabular-nums ${!hasData ? 'text-gray-300' : net >= 0 ? 'text-teal-600' : 'text-red-600'}`}>
                                {hasData ? `${net >= 0 ? '+' : '−'}${formatAmount(Math.abs(net))}` : '—'}
                              </span>
                            </div>
                            {hasData && (
                              <p className="text-xs mt-0.5 flex items-center gap-2">
                                <span className="text-emerald-700 tabular-nums">In {m.Income ? formatAmount(m.Income) : '—'}</span>
                                <span className="text-gray-300">·</span>
                                <span className="text-rose-600 tabular-nums">Out {m.Expense ? formatAmount(m.Expense) : '—'}</span>
                              </p>
                            )}
                          </li>
                        );
                      })}
                    </ul>

                    {/* ── sm+ : table with a pinned Month column ── */}
                    <div className="hidden sm:block overflow-x-auto scroll-x-hint -mx-5 px-5">
                      <table className="w-full min-w-[420px] text-sm">
                        <thead>
                          <tr className="text-xs text-gray-500 uppercase tracking-wide border-b border-gray-100">
                            <th className="sticky left-0 z-10 bg-white py-2 pr-4 text-left font-medium">Month</th>
                            <th className="py-2 px-3 text-right font-medium text-emerald-600 whitespace-nowrap">Income</th>
                            <th className="py-2 px-3 text-right font-medium text-rose-500 whitespace-nowrap">Expense</th>
                            <th className="py-2 pl-3 text-right font-medium text-teal-600 whitespace-nowrap">Net</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100">
                          {monthlyBars.map(m => {
                            const net     = m.Income - m.Expense;
                            const hasData = m.Income > 0 || m.Expense > 0;
                            return (
                              <tr key={m.name} className="group hover:bg-gray-50">
                                <td className="sticky left-0 z-10 bg-white group-hover:bg-gray-50 py-2 pr-4 font-medium text-gray-700">{m.name}</td>
                                <td className="py-2 px-3 text-right text-emerald-700 tabular-nums whitespace-nowrap">{m.Income  ? formatAmount(m.Income)  : '—'}</td>
                                <td className="py-2 px-3 text-right text-rose-600 tabular-nums whitespace-nowrap">{m.Expense ? formatAmount(m.Expense) : '—'}</td>
                                <td className={`py-2 pl-3 text-right font-semibold tabular-nums whitespace-nowrap ${!hasData ? 'text-gray-300' : net >= 0 ? 'text-teal-600' : 'text-red-600'}`}>
                                  {hasData ? formatAmount(net) : '—'}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </ChartCard>

                  <SectionHeading>Category breakdown — {year}</SectionHeading>
                  <CategorySection
                    categories={viewCategories}
                    showAvg={true}
                    compareMode="none"
                    compCategories={null}
                    onCategoryClick={handleCategoryClick}
                    kind={kind}
                    filtersActive={filtersActive}
                    onClearFilters={clearFilters}
                  />

                  {!filtersActive && (
                    <>
                      <SectionHeading>Merchants — {year}</SectionHeading>
                      <ChartCard title="Top merchants" hint="Tap a merchant to see its transactions">
                        <TopMerchants year={year} month={null} onMerchantClick={handleMerchantClick} />
                      </ChartCard>
                    </>
                  )}
                  </>)}
                </div>
              )}
            </>
          )}
        </main>
      </div>

      {drilldown && (
        <TransactionDrilldownModal
          title={drilldown.title}
          subtitle={drilldown.subtitle}
          transactions={drilldownTxns}
          loading={loadingDrilldown}
          failed={drilldown.failed}
          emptyText={filtersActive ? 'No transactions match these filters.' : 'No transactions here.'}
          onClose={() => setDrilldown(null)}
          footer={drilldownDashboardHref && (
            <button
              onClick={() => router.push(drilldownDashboardHref)}
              className="text-xs font-semibold text-teal-600 hover:text-teal-700"
            >
              Open in dashboard →
            </button>
          )}
        />
      )}
    </AuthGuard>
  );
}

// useSearchParams needs a Suspense boundary in the App Router.
export default function AnalyticsPage() {
  return (
    <Suspense>
      <AnalyticsPageInner />
    </Suspense>
  );
}

// ─── Reusable UI pieces ───────────────────────────────────────────────────────
function ChartCard({ title, hint, children }) {
  return (
    <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-5">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mb-4">
        <h3 className="text-sm font-semibold text-gray-700">{title}</h3>
        {hint && <span className="text-xs text-gray-400 italic">{hint}</span>}
      </div>
      {children}
    </div>
  );
}

const SUMMARY_TIPS = {
  'Income':              'Total money received this period from all income transactions.',
  'Expense':             'Total money spent this period across all expense categories.',
  'Net':                 'Income minus expenses. Positive (green) means you saved money; negative (red) means you overspent.',
  'Savings rate':        'Percentage of income you kept. Formula: (Income − Expense) ÷ Income × 100. Aim for 20%+.',
  'Total Income':        'Sum of all income transactions across every month of this year.',
  'Total Expense':       'Sum of all expense transactions across every month of this year.',
  'Avg monthly expense': 'Your total expenses divided by 12 — a rough benchmark for how much you spend each month.',
};

const FILTERED_NOTE = ' Counts only the transactions matching the active filters, not the whole period.';
const SUPPRESSED_RATE_TIP = 'Hidden while filters are active. A savings rate over a filtered slice is not your savings rate — filter out expenses and it would always read 100%.';

function SummaryCard({ label, value, color, tip }) {
  const cls = { emerald: 'text-emerald-700', rose: 'text-rose-600', teal: 'text-teal-700' }[color] ?? 'text-gray-800';
  const base = label.replace(/ \(filtered\)$/, '');
  const text = tip ?? (SUMMARY_TIPS[base] ? SUMMARY_TIPS[base] + (base === label ? '' : FILTERED_NOTE) : null);
  return (
    <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-4">
      <div className="flex items-center gap-1.5 mb-1">
        <p className="text-xs text-gray-500">{label}</p>
        {text && <Tooltip text={text} fixed />}
      </div>
      <p className={`text-lg font-bold ${cls}`}>{value}</p>
    </div>
  );
}

function SectionHeading({ children }) {
  return (
    <div className="flex items-center gap-3">
      <div className="flex-1 h-px bg-gray-200" />
      <span className="text-xs font-semibold text-gray-500 uppercase tracking-wider whitespace-nowrap">{children}</span>
      <div className="flex-1 h-px bg-gray-200" />
    </div>
  );
}
