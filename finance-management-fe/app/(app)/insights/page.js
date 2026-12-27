'use client';
import { useRouter } from 'next/navigation';
import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { invalidateSavingsCategories } from '@/lib/savingsCategories';
import { getAiStatus, getTransactions, getAnomalies, getExplainability, getRecurring, getYearOverYear, getRunway, getMLInsights, refreshMLInsights, getGroupSummary, getGamificationSummary, classifyAllCategories, setCategoryGroup, getGroupBudgets, setGroupBudget, getRangeTransactions, getInsightDismissals, dismissInsight, restoreInsight } from '@/lib/api';
import { setAddPrefill } from '@/lib/addPrefill';
import { useFormatAmount } from '@/components/CurrencyContext';
import { capitalizeFirst as cap, cadenceLabel, billCadenceLabel, dueLabel } from '@/lib/format';
import { buildInsights, MATERIALITY_FLOOR, selectTopInsights } from '@/lib/insightFeed';
import { SPENDING_GROUPS } from '@/lib/spendingGroups';
import { SkeletonLine, SkeletonBox } from '@/components/Skeleton';
import LoadFailed from '@/components/LoadFailed';
import MoneyInput from '@/components/MoneyInput';
import Tooltip from '@/components/Tooltip';
import { useToast } from '@/components/ToastContext';
import CashFlowCard from '@/components/CashFlowCard';
import TransactionDrilldownModal from '@/components/TransactionDrilldownModal';
import CategorySpendRow from '@/components/CategorySpendRow';
import CategoryInside from '@/components/CategoryInside';
import { InsightDismissButton, InsightDismissGutter, InsightDismissPanel, DismissedInsightsPanel, NoInsightsLeft } from '@/components/InsightDismiss';
import { withoutDismissed, dismissKeyOf, parseDismissalKey } from '@/lib/insightDismissals';


function timeAgo(date) {
  if (!date) return null;
  const secs = Math.floor((Date.now() - new Date(date)) / 1000);
  if (secs < 60)  return 'just now';
  if (secs < 3600) return `${Math.floor(secs / 60)}m ago`;
  if (secs < 86400) return `${Math.floor(secs / 3600)}h ago`;
  return `${Math.floor(secs / 86400)}d ago`;
}

function RefreshButton({ generatedAt, onRefresh, loading, stale }) {
  return (
    <div className="flex items-center gap-2 shrink-0">
      {stale && (
        <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 dark:bg-amber-950/50 dark:text-amber-400">
          Stale
        </span>
      )}
      {!stale && generatedAt?.ts && (
        <span className="hidden sm:inline text-xs text-gray-400 dark:text-slate-500">
          {`Updated ${timeAgo(generatedAt.ts)}`}
        </span>
      )}
      <button
        onClick={onRefresh}
        disabled={loading}
        title={!stale && generatedAt?.ts ? `Updated ${timeAgo(generatedAt.ts)}` : undefined}
        className="flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-lg border border-gray-200 dark:border-slate-700 text-gray-500 dark:text-slate-400 hover:bg-gray-50 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed transition-all"
      >
        <svg className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
        </svg>
        {loading ? 'Refreshing…' : 'Refresh'}
      </button>
    </div>
  );
}


const LEVEL = {
  danger: { dot: 'bg-rose-500',    badge: 'bg-rose-100 text-rose-700',     label: 'Alert' },
  warn:   { dot: 'bg-amber-400',   badge: 'bg-amber-100 text-amber-700',    label: 'Watch' },
  info:   { dot: 'bg-teal-500',    badge: 'bg-teal-100 text-teal-700',      label: 'Info'  },
  good:   { dot: 'bg-emerald-500', badge: 'bg-emerald-100 text-emerald-700', label: 'Good' },
};

function InsightFeed({ explain, runway, anomaly, ml, recurring, loading, dismissals, onDismiss, onRestore }) {
  const formatAmount = useFormatAmount();
  const [dismissing, setDismissing] = useState(null);
  if (loading) {
    return (
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-gray-200 dark:border-slate-700 shadow-sm overflow-hidden mb-6 animate-pulse">
        <div className="px-5 py-3 border-b border-gray-100 dark:border-slate-800">
          <div className="h-3 w-40 bg-gray-100 dark:bg-slate-800 rounded" />
        </div>
        {[1,2,3].map(i => (
          <div key={i} className="flex items-center gap-3 px-5 py-3.5 border-b border-gray-50 dark:border-slate-800">
            <div className="w-2 h-2 rounded-full bg-gray-200 dark:bg-slate-700 flex-shrink-0" />
            <div className="h-3 bg-gray-100 dark:bg-slate-800 rounded flex-1" />
            <div className="w-12 h-5 bg-gray-100 dark:bg-slate-800 rounded-full flex-shrink-0" />
          </div>
        ))}
      </div>
    );
  }

  const insights = withoutDismissed(buildInsights(explain, runway, anomaly, ml, recurring, formatAmount), dismissals);
  const top = selectTopInsights(insights, MATERIALITY_FLOOR.of(explain));
  if (!top.length && !dismissals?.length) return null;

  const dismissRow = async (key, reason) => {
    await onDismiss({ ...parseDismissalKey(key), reason });
    setDismissing(null);
  };

  return (
    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-gray-200 dark:border-slate-700 shadow-sm overflow-hidden mb-6">
      <div className="px-5 py-3 border-b border-gray-100 dark:border-slate-800 flex items-center gap-2">
        <p className="text-xs font-semibold text-gray-400 uppercase tracking-widest">What your data is saying</p>
        <Tooltip text="Auto-generated highlights ranked by how much money is at stake, then by urgency. Anything too small to change your month is left out." position="bottom" align="left" fixed />
      </div>
      <div className="divide-y divide-gray-50 dark:divide-slate-800">
        {top.map((ins) => {
          const s = LEVEL[ins.level] ?? LEVEL.info;
          const inner = (
            <>
              <span className={`w-2 h-2 rounded-full flex-shrink-0 ${s.dot}`} />
              <p className="text-sm text-gray-700 dark:text-slate-300 flex-1 min-w-0 leading-snug">{ins.text}</p>
              <div className="flex items-center gap-2 flex-shrink-0">
                <span className={`text-xs font-semibold px-2.5 py-0.5 rounded-full ${s.badge}`}>{s.label}</span>
                {ins.anchor && (
                  <span className="text-xs text-teal-600 dark:text-teal-400 font-medium whitespace-nowrap">
                    <span className="hidden sm:inline">{ins.cta ?? 'See details'} </span>→
                  </span>
                )}
              </div>
            </>
          );
          const dismissKey = dismissKeyOf(ins);
          const rowBase = 'flex items-center gap-3 pl-5 pr-1 py-3.5 flex-1 min-w-0';
          const body = ins.anchor ? (
            <a
              href={`#${ins.anchor}`}
              className={`${rowBase} hover:bg-gray-50 dark:hover:bg-slate-800/50 transition-colors cursor-pointer`}
            >
              {inner}
            </a>
          ) : (
            <div className={rowBase}>
              {inner}
            </div>
          );
          return (
            <div key={ins.key}>
              <div className="flex items-stretch">
                {body}
                {dismissKey ? (
                  <InsightDismissButton
                    open={dismissing === dismissKey}
                    onToggle={() => setDismissing(prev => (prev === dismissKey ? null : dismissKey))}
                  />
                ) : (
                  <InsightDismissGutter />
                )}
              </div>
              {dismissKey && dismissing === dismissKey && (
                <InsightDismissPanel
                  onChoose={(reason) => dismissRow(dismissKey, reason)}
                  onCancel={() => setDismissing(null)}
                />
              )}
            </div>
          );
        })}
      </div>
      {!top.length && <NoInsightsLeft />}
      <DismissedInsightsPanel dismissals={dismissals} onRestore={onRestore} />
    </div>
  );
}


// Nothing is shown while this is unknown, or on a server without AI.
const useAiStatus = () => {
  const [status, setStatus] = useState(null);
  useEffect(() => { getAiStatus().then(res => setStatus(res.data)).catch(() => {}); }, []);
  return status?.available ? status : null;
};

const thisMonth = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
};

function ExplainCard({ data }) {
  const formatAmount = useFormatAmount();
  const ai = useAiStatus();
  const [inside, setInside] = useState(null);
  const maxPct = Math.max(...data.topCategories.map(c => c.pct), 1);
  return (
    <div className="p-5">
      <p className="text-sm text-gray-500 dark:text-slate-400 mb-5 italic leading-relaxed">&ldquo;{data.summary}&rdquo;</p>
      <div className="space-y-4">
        {data.topCategories.map((c, i) => (
          <CategorySpendRow key={c.category} rank={i + 1} name={cap(c.category)} category={c} maxPct={maxPct} explain={data}
            onLookInside={ai?.enabled ? () => setInside(c.category) : undefined} />
        ))}
      </div>
      {ai && !ai.enabled && (
        <p className="mt-4 text-xs text-gray-500">
          Want to see what a category is made of? <Link href="/settings" className="font-medium text-teal-700 hover:underline">Turn on AI in Settings</Link>
        </p>
      )}
      {inside && <CategoryInside category={inside} title={cap(inside)} month={thisMonth()} onClose={() => setInside(null)} />}
      <div className="mt-5 pt-4 border-t border-gray-100 dark:border-slate-800 flex items-center justify-between">
        <p className="text-xs text-gray-400">Total this month</p>
        <p className="text-sm font-bold text-gray-700 dark:text-slate-300">{formatAmount(data.totalOutcome)}</p>
      </div>
    </div>
  );
}


const SEV_CONFIG = {
  high:   { badge: 'bg-rose-100 text-rose-700',   bar: 'bg-rose-400'   },
  medium: { badge: 'bg-amber-100 text-amber-700',  bar: 'bg-amber-400'  },
  low:    { badge: 'bg-gray-100 text-gray-600',    bar: 'bg-gray-300'   },
};

function MLAnomalyList({ data }) {
  const formatAmount = useFormatAmount();

  if (!data?.anomalies?.length) {
    return (
      <div className="p-8 text-center">
        <p className="text-3xl mb-3">✅</p>
        <p className="text-sm font-semibold text-gray-700 dark:text-slate-300">Nothing stands out this month</p>
        <p className="text-xs text-gray-400 mt-1">Compared with your past spending in each category. New categories have nothing to compare with yet.</p>
      </div>
    );
  }

  return (
    <div className="divide-y divide-gray-100 dark:divide-slate-800">
      {data.anomalies.map((a) => {
        const sev = SEV_CONFIG[a.severity] ?? SEV_CONFIG.low;
        return (
          <div key={a.id} className="p-4 sm:p-5 hover:bg-gray-50 dark:hover:bg-slate-800/50 transition-colors">
            <div className="flex items-start justify-between gap-2 mb-1">
              <p className="text-sm font-semibold text-gray-900 dark:text-slate-100 leading-snug min-w-0 flex-1 break-words pr-2">
                {a.description}
              </p>
              <p className="text-sm font-bold text-gray-900 dark:text-slate-100 shrink-0 tabular-nums whitespace-nowrap">
                {formatAmount(a.amount)}
              </p>
            </div>
            <p className="text-xs text-gray-400 capitalize mb-2">{a.category} · {a.date}</p>

            {/* Severity score bar */}
            <div className="flex items-center gap-2 mb-2">
              <div className="flex-1 h-1 bg-gray-100 dark:bg-slate-800 rounded-full overflow-hidden">
                <div className={`h-1 rounded-full ${sev.bar}`} style={{ width: `${Math.round(a.score * 100)}%` }} />
              </div>
              <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${sev.badge}`}>
                {a.severity === 'high' ? 'High' : a.severity === 'medium' ? 'Medium' : 'Low'} anomaly
              </span>
            </div>

            <p className="text-xs text-gray-500 dark:text-slate-400">{a.label}</p>
            {/* State the comparison, so the alert can be judged rather than just trusted. */}
            {a.baseline_count > 0 && a.category_avg > 0 && (
              <p className="text-xs text-gray-400 dark:text-slate-500 mt-0.5">
                Compared with {a.baseline_count} other {a.category} transaction{a.baseline_count > 1 ? 's' : ''} · typically {formatAmount(a.category_avg)}
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}

// Fallback shown only when ML is unavailable.
function RuleBasedAnomalyList({ data }) {
  const formatAmount = useFormatAmount();
  if (data.count === 0) {
    return (
      <div className="p-8 text-center">
        <p className="text-3xl mb-3">✅</p>
        <p className="text-sm font-semibold text-gray-700 dark:text-slate-300">Nothing stands out this month</p>
        <p className="text-xs text-gray-400 mt-1">Compared with your average in each category</p>
      </div>
    );
  }
  return (
    <div className="divide-y divide-gray-100 dark:divide-slate-800">
      {data.anomalies.map((a) => (
        <div key={String(a.id)} className="p-4 sm:p-5 hover:bg-gray-50 dark:hover:bg-slate-800/50 transition-colors">
          <div className="flex items-start justify-between gap-2">
            <p className="text-sm font-semibold text-gray-900 dark:text-slate-100 leading-snug flex-1 break-words pr-2">{a.description}</p>
            <p className="text-sm font-bold text-gray-900 dark:text-slate-100 shrink-0 tabular-nums whitespace-nowrap">{formatAmount(a.amount)}</p>
          </div>
          <p className="text-xs text-gray-400 mt-0.5 capitalize">{a.category}</p>
          <div className="flex flex-wrap gap-1.5 mt-2.5">
            {a.flags.map((f, i) => (
              <span key={i} className={`text-xs font-medium px-2 py-0.5 rounded-full ${f.type === 'first_time' ? 'bg-teal-100 text-teal-700' : 'bg-rose-100 text-rose-700'}`}>
                {f.type === 'first_time' ? 'New category' : `${f.ratio}× above avg`}
              </span>
            ))}
          </div>
          {a.flags.map((f, i) => <p key={i} className="text-xs text-gray-500 mt-1">{f.message}</p>)}
        </div>
      ))}
    </div>
  );
}


const GROUP_META = {
  essential:     { ...SPENDING_GROUPS.essential,     icon: '🏠', desc: 'Rent, food, utilities, transport, health' },
  discretionary: { ...SPENDING_GROUPS.discretionary, icon: '🎯', desc: 'Dining out, shopping, travel, entertainment' },
  savings:       { ...SPENDING_GROUPS.savings,       icon: '💰', desc: 'Investments, emergency fund, deposits' },
  social:        { ...SPENDING_GROUPS.social,        icon: '🤝', desc: 'Gifts, donations, sharing, family' },
  income:        { ...SPENDING_GROUPS.income,        icon: '📥', desc: 'Salary, freelance, dividends' },
  other:         { ...SPENDING_GROUPS.other,         icon: '📦', desc: 'Unclassified categories' },
};

function GroupBreakdown({ data, onReclassify, reclassifying, onMoveCategory, movingCategory }) {
  const formatAmount = useFormatAmount();
  const [expanded, setExpanded] = useState(null);
  if (!data?.groups?.length) return (
    <div className="p-8 text-center space-y-2">
      <p className="text-2xl">📂</p>
      <p className="text-sm text-gray-500 dark:text-slate-400">No spending data this month</p>
    </div>
  );

  const maxPct = Math.max(...data.groups.map(g => g.pct), 1);

  return (
    <div className="p-5">
      {/* Bar chart */}
      <div className="flex h-4 rounded-full overflow-hidden gap-0.5 mb-5">
        {data.groups.map(g => {
          const meta = GROUP_META[g.group] ?? GROUP_META.other;
          return (
            <div
              key={g.group}
              className="transition-all duration-700 cursor-pointer hover:opacity-80"
              style={{ width: `${g.pct}%`, minWidth: 3, background: meta.color }}
              title={`${meta.label}: ${g.pct}%`}
              onClick={() => setExpanded(expanded === g.group ? null : g.group)}
            />
          );
        })}
      </div>

      {/* Group rows */}
      <div className="space-y-3">
        {data.groups.map(g => {
          const meta = GROUP_META[g.group] ?? GROUP_META.other;
          const isOpen = expanded === g.group;
          return (
            <div key={g.group}>
              <button
                className="w-full flex items-center gap-3 text-left hover:bg-gray-50 dark:hover:bg-slate-800/50 rounded-xl px-2 py-1.5 -mx-2 transition-colors"
                onClick={() => setExpanded(isOpen ? null : g.group)}
              >
                <span className="text-base shrink-0">{meta.icon}</span>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-1">
                    <span className="text-sm font-semibold text-gray-800 dark:text-slate-200">{meta.label}</span>
                    <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${meta.badge}`}>{g.pct}%</span>
                  </div>
                  <div className="w-full bg-gray-100 dark:bg-slate-800 rounded-full h-1.5 overflow-hidden">
                    <div className="h-1.5 rounded-full transition-all duration-700" style={{ width: `${(g.pct / maxPct) * 100}%`, background: meta.color }} />
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <p className="text-sm font-bold tabular-nums text-gray-900 dark:text-slate-100">{formatAmount(g.total)}</p>
                  <p className="text-xs text-gray-400">{g.categories.length} cat.</p>
                </div>
                <svg className={`w-4 h-4 text-gray-400 shrink-0 transition-transform ${isOpen ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                </svg>
              </button>

              {/* Expanded sub-categories */}
              {isOpen && (
                <div className="ml-8 mt-1 mb-2 space-y-1">
                  {g.categories.map(c => {
                    const isMoving = movingCategory === String(c._id);
                    return (
                      <div key={c.name} className="flex items-center gap-2 py-1 px-2 rounded-lg hover:bg-gray-50 dark:hover:bg-slate-800/40">
                        <span className="flex-1 text-xs text-gray-600 dark:text-slate-400 capitalize truncate">{c.name}</span>
                        <span className="text-xs font-semibold tabular-nums text-gray-700 dark:text-slate-300 shrink-0">{formatAmount(c.total)}</span>
                        {/* Group picker */}
                        {isMoving ? (
                          <span className="w-3 h-3 border-2 border-teal-500 border-t-transparent rounded-full animate-spin shrink-0" />
                        ) : (
                          <select
                            value={g.group}
                            onChange={(e) => onMoveCategory && onMoveCategory(String(c._id), e.target.value)}
                            disabled={!!movingCategory}
                            onClick={(e) => e.stopPropagation()}
                            title="Move to group"
                            className="text-base sm:text-[10px] sm:leading-none max-w-[6.5rem] sm:max-w-none border border-gray-200 dark:border-slate-700 rounded-md px-1 py-0.5 bg-white dark:bg-slate-900 text-gray-500 dark:text-slate-400 cursor-pointer hover:border-teal-400 focus:outline-none focus:ring-1 focus:ring-teal-500 disabled:opacity-40 shrink-0"
                          >
                            {Object.entries(GROUP_META).map(([value, option]) => (
                              <option key={value} value={value}>{option.icon} {option.label}</option>
                            ))}
                          </select>
                        )}
                      </div>
                    );
                  })}
                  <p className="text-[10px] text-gray-400 px-2 pt-1 italic">{meta.desc}</p>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="mt-4 pt-4 border-t border-gray-100 dark:border-slate-800 flex items-center justify-between">
        <p className="text-xs text-gray-400">Total expenses this month</p>
        <p className="text-sm font-bold text-gray-700 dark:text-slate-300">{formatAmount(data.total)}</p>
      </div>

      <button
        onClick={onReclassify}
        disabled={reclassifying}
        className="mt-3 w-full text-xs text-gray-400 hover:text-teal-600 dark:hover:text-teal-400 transition-colors disabled:opacity-40 text-center"
      >
        {reclassifying ? 'Classifying…' : '↻ Re-classify categories'}
      </button>
    </div>
  );
}


function SpendingMixBar({ data, onSegmentClick }) {
  const formatAmount = useFormatAmount();
  if (!data || !(data.total > 0)) return null;

  const committed = (data.fixed || 0) + (data.semi || 0);
  const flexible  = (data.flexible || 0) + (data.unknown || 0);
  const total     = data.total;
  const pct = (n) => Math.round((n / total) * 100);
  const cats = data.categories || {};

  const segments = [
    { key: 'committed', label: 'Committed', amount: committed, bar: 'bg-teal-500',  dot: 'bg-teal-500',  desc: 'Fixed costs — rent, bills, subscriptions',      categories: [...(cats.fixed || []), ...(cats.semi || [])] },
    { key: 'flexible',  label: 'Flexible',  amount: flexible,  bar: 'bg-amber-400', dot: 'bg-amber-400', desc: 'Discretionary — the spending you can steer', categories: [...(cats.flexible || []), ...(cats.unknown || [])] },
  ];
  const clickable = typeof onSegmentClick === 'function' && !!data.categories;

  return (
    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-gray-200 dark:border-slate-700 shadow-sm overflow-hidden mb-6">
      <div className="px-5 pt-4 pb-3 border-b border-gray-100 dark:border-slate-800 flex items-center gap-2">
        <h2 className="text-base font-bold text-gray-900 dark:text-slate-100">⚖️ Spending Mix</h2>
        <Tooltip text="How much of this month's spending is committed (fixed costs you can't easily move) vs flexible (discretionary spending you can steer)." align="left" fixed />
      </div>
      <div className="p-5">
        {/* The bar itself is a tap target; a thin segment is unhittable on a
            phone, so each legend row below repeats the same drill-down. */}
        <div className="flex h-4 rounded-full overflow-hidden gap-0.5 mb-4">
          {segments.map(s => s.amount > 0 && (
            <button
              key={s.key}
              type="button"
              disabled={!clickable}
              onClick={() => clickable && onSegmentClick(s)}
              className={`${s.bar} transition-all duration-700 ${clickable ? 'cursor-pointer' : 'cursor-default'}`}
              style={{ width: `${(s.amount / total) * 100}%`, minWidth: 3 }}
              title={`${s.label}: ${pct(s.amount)}%`}
              aria-label={`${s.label} ${pct(s.amount)} percent`}
            />
          ))}
        </div>
        <div className="space-y-2.5">
          {segments.map(s => (
            <button
              key={s.key}
              type="button"
              disabled={!clickable}
              onClick={() => clickable && onSegmentClick(s)}
              className={`w-full text-left flex items-center gap-3 rounded-lg -mx-1 px-1 py-1 ${clickable ? 'hover:bg-gray-50 dark:hover:bg-slate-800/40' : ''}`}
            >
              <span className={`w-2.5 h-2.5 rounded-sm shrink-0 ${s.dot}`} />
              <div className="min-w-0 flex-1">
                <span className="text-sm font-semibold text-gray-800 dark:text-slate-200">{s.label}</span>
                <span className="text-xs text-gray-400 dark:text-slate-500 ml-2">{s.desc}</span>
              </div>
              <div className="text-right shrink-0 tabular-nums">
                <p className="text-sm font-bold text-gray-900 dark:text-slate-100 whitespace-nowrap">{formatAmount(s.amount)}</p>
                <p className="text-xs text-gray-400">{pct(s.amount)}%</p>
              </div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}


const CAP_GROUPS = ['essential', 'discretionary', 'savings', 'social'];

function GroupBudgetCaps({ data, onSave, savingGroup }) {
  const formatAmount = useFormatAmount();
  const [editing, setEditing] = useState(false);
  const [drafts, setDrafts]   = useState({}); // group -> amount changed and not yet saved, 0 for no cap

  if (!data?.groups) return null;
  const byGroup = Object.fromEntries(data.groups.map(g => [g.group, g]));
  const hasCaps = data.hasCaps;

  const commit = async (group) => {
    if (!(group in drafts)) return;
    if (!await onSave(group, drafts[group])) return;
    setDrafts(({ [group]: _saved, ...rest }) => rest);
  };

  if (!hasCaps && !editing) {
    return (
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-gray-200 dark:border-slate-700 shadow-sm overflow-hidden mb-6">
        <div className="px-5 py-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <h2 className="text-base font-bold text-gray-900 dark:text-slate-100">🧧 Group Budgets</h2>
            <Tooltip text="Optional soft caps for each spending group (essential, discretionary, savings, social), layered on top of your single monthly budget. Nothing is blocked — a cap just shows a progress bar so you can steer before month-end." align="left" fixed />
          </div>
          <button
            onClick={() => setEditing(true)}
            className="text-xs font-semibold text-teal-600 dark:text-teal-400 hover:text-teal-700 shrink-0"
          >
            Set caps
          </button>
        </div>
        <p className="px-5 pb-4 -mt-1 text-xs text-gray-500 dark:text-slate-400">
          Keep each spending group in check with an optional monthly cap.
        </p>
      </div>
    );
  }

  return (
    <div className="bg-white dark:bg-slate-900 rounded-2xl border border-gray-200 dark:border-slate-700 shadow-sm overflow-hidden mb-6">
      <div className="px-5 pt-4 pb-3 border-b border-gray-100 dark:border-slate-800 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <h2 className="text-base font-bold text-gray-900 dark:text-slate-100">🧧 Group Budgets</h2>
          <Tooltip text="Optional soft caps per spending group, on top of your single monthly budget. Leave a cap blank to remove it." align="left" fixed />
        </div>
        <button
          onClick={() => setEditing(e => !e)}
          className="text-xs font-semibold text-teal-600 dark:text-teal-400 hover:text-teal-700 shrink-0"
        >
          {editing ? 'Done' : 'Edit caps'}
        </button>
      </div>

      <div className="p-5 space-y-4">
        {CAP_GROUPS.map(group => {
          const meta = GROUP_META[group] ?? GROUP_META.other;
          const row  = byGroup[group] || { spent: 0, cap: null, pct: null, over: false };
          const busy = savingGroup === group;
          const pct  = row.cap && row.cap > 0 ? Math.min((row.spent / row.cap) * 100, 100) : 0;
          const over = row.over;

          return (
            <div key={group}>
              <div className="flex items-center gap-2 mb-1.5">
                <span className="text-base shrink-0">{meta.icon}</span>
                <span className="text-sm font-semibold text-gray-800 dark:text-slate-200 flex-1">{meta.label}</span>
                {row.cap != null && !editing && (
                  <span className={`text-xs font-semibold tabular-nums ${over ? 'text-rose-500' : 'text-gray-500 dark:text-slate-400'}`}>
                    {formatAmount(row.spent)} / {formatAmount(row.cap)}
                    {over && ' · over'}
                  </span>
                )}
                {editing && (
                  <div className="flex items-center gap-1.5">
                    <MoneyInput
                      aria-label={`Monthly cap for ${meta.label}`}
                      placeholder="No cap"
                      value={drafts[group] ?? row.cap ?? 0}
                      onChange={(amount) => setDrafts(d => ({ ...d, [group]: amount }))}
                      onBlur={() => commit(group)}
                      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
                      disabled={busy}
                      className="w-32 text-base sm:text-xs text-right tabular-nums border border-gray-200 dark:border-slate-700 rounded-lg px-2 py-1 bg-white dark:bg-slate-900 text-gray-800 dark:text-slate-200 focus:outline-none focus:ring-1 focus:ring-teal-500 disabled:opacity-40"
                    />
                    {busy && <span className="w-3 h-3 border-2 border-teal-500 border-t-transparent rounded-full animate-spin" />}
                  </div>
                )}
              </div>

              {/* Progress bar — only when a cap exists */}
              {row.cap != null ? (
                <div className="w-full bg-gray-100 dark:bg-slate-800 rounded-full h-2 overflow-hidden">
                  <div
                    className={`h-2 rounded-full transition-all duration-700 ${over ? 'bg-rose-500' : ''}`}
                    style={{ width: `${pct}%`, background: over ? undefined : meta.color }}
                  />
                </div>
              ) : (
                !editing && <p className="text-xs text-gray-400 dark:text-slate-500">No cap set · {formatAmount(row.spent)} spent</p>
              )}
            </div>
          );
        })}

        {editing && (
          <p className="text-[11px] text-gray-400 dark:text-slate-500 pt-1">
            Caps recur every month. Clear a field to remove its cap. Nothing is blocked — this is a guide, not a hard limit.
          </p>
        )}
      </div>
    </div>
  );
}

const HEALTH_BANDS = {
  excellent:       { label: 'Excellent',      ring: '#10b981', chip: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400' },
  healthy:         { label: 'Healthy',         ring: '#14b8a6', chip: 'bg-teal-100 text-teal-700 dark:bg-teal-950/50 dark:text-teal-400' },
  building:        { label: 'Building',        ring: '#f59e0b', chip: 'bg-amber-100 text-amber-700 dark:bg-amber-950/50 dark:text-amber-400' },
  needs_attention: { label: 'Needs attention', ring: '#f43f5e', chip: 'bg-rose-100 text-rose-700 dark:bg-rose-950/50 dark:text-rose-400' },
};
const HEALTH_FOCUS = {
  savings:   'Try to keep a bit more of your income',
  emergency: 'Build up your emergency fund',
  budget:    "You're spending above your budget pace",
  goals:     'Add a little toward your savings goals',
};
const PILLAR_HINT = {
  savings:   'no income logged yet',
  emergency: 'not enough history yet',
  budget:    'set a monthly budget to include this',
  goals:     'add a savings goal to include this',
};

function HealthScoreCard({ health }) {
  if (!health || health.score == null) return null;
  const band = HEALTH_BANDS[health.band] || HEALTH_BANDS.building;
  const available = health.components.filter(c => c.available);
  const weakest = available.slice().sort((a, b) => a.score - b.score)[0];
  const focus = weakest && weakest.score < 70 ? weakest : null;

  const R = 34, C = 2 * Math.PI * R;
  const offset = C * (1 - health.score / 100);

  return (
    <div id="health" className="bg-white dark:bg-slate-900 rounded-2xl border border-gray-200 dark:border-slate-700 shadow-sm p-5 mb-6">
      <div className="flex items-center gap-4">
        <div className="relative shrink-0" style={{ width: 84, height: 84 }}>
          <svg width="84" height="84" viewBox="0 0 84 84">
            <circle cx="42" cy="42" r={R} fill="none" strokeWidth="8" className="stroke-gray-100 dark:stroke-slate-800" />
            <circle cx="42" cy="42" r={R} fill="none" strokeWidth="8" stroke={band.ring} strokeLinecap="round"
              strokeDasharray={C} strokeDashoffset={offset} transform="rotate(-90 42 42)"
              style={{ transition: 'stroke-dashoffset 0.8s ease' }} />
          </svg>
          <div className="absolute inset-0 flex items-center justify-center">
            <span className="text-2xl font-black text-gray-900 dark:text-slate-100 tabular-nums">{health.score}</span>
          </div>
        </div>
        <div className="min-w-0 flex-1">
          {/* Wraps rather than overflows: at phone width the title, the band chip
              and the tooltip cannot share one line. */}
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h2 className="text-base font-bold text-gray-900 dark:text-slate-100">Financial Health</h2>
            <span className={`text-xs font-semibold px-2 py-0.5 rounded-full whitespace-nowrap ${band.chip}`}>{band.label}</span>
            <Tooltip text="A 0–100 score from four pillars: your savings rate, emergency-fund coverage, budget adherence, and goal progress. Pillars you haven't set up yet are left out, not counted against you." align="left" fixed />
          </div>
          <p className="text-xs text-gray-500 dark:text-slate-400 mt-1">
            {focus ? `Focus: ${HEALTH_FOCUS[focus.key] || `improve your ${focus.label.toLowerCase()}`}` : 'All your money pillars are looking strong'}
          </p>
        </div>
      </div>

      {/* Per-pillar bars */}
      <div className="grid grid-cols-2 gap-x-5 gap-y-2 mt-4">
        {health.components.map(c => (
          <div key={c.key}>
            <div className="flex items-center justify-between text-xs mb-1">
              <span className="text-gray-500 dark:text-slate-400">{c.label}</span>
              <span className="text-gray-400 dark:text-slate-500 tabular-nums">{c.available ? `${c.score}` : '—'}</span>
            </div>
            <div className="h-1.5 rounded-full bg-gray-100 dark:bg-slate-800 overflow-hidden">
              {c.available
                ? <div className="h-1.5 rounded-full" style={{ width: `${c.score}%`, background: band.ring }} />
                : null}
            </div>
            {!c.available && <p className="text-[10px] text-gray-400 dark:text-slate-600 mt-0.5">{PILLAR_HINT[c.key]}</p>}
          </div>
        ))}
      </div>
    </div>
  );
}


function LogBillButton({ merchant, category, amount }) {
  const router = useRouter();
  return (
    <button
      type="button"
      aria-label={`Log ${cap(merchant)}`}
      onClick={() => {
        setAddPrefill({ type: 'expense', description: cap(merchant), category, amount });
        router.push('/add');
      }}
      className="shrink-0 px-2.5 py-1.5 rounded-lg border border-teal-300 dark:border-teal-700 text-xs font-semibold text-teal-700 dark:text-teal-300 hover:bg-teal-50 dark:hover:bg-teal-950/40 transition-colors"
    >
      Log it
    </button>
  );
}

function RecurringCard({ data }) {
  const formatAmount = useFormatAmount();
  const frequent = data?.frequent || [];
  if (!data || !(data.count > 0 || frequent.length > 0)) return null;

  return (
    <div id="recurring" className="bg-white dark:bg-slate-900 rounded-2xl border border-gray-200 dark:border-slate-700 shadow-sm overflow-hidden mb-6">
      <div className="px-5 pt-4 pb-3 border-b border-gray-100 dark:border-slate-800 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <h2 className="text-base font-bold text-gray-900 dark:text-slate-100">🔁 Recurring &amp; Subscriptions</h2>
          <Tooltip text="Bills and subscriptions only: a fixed-ish amount on a precise monthly-or-longer schedule, in a category that isn't everyday spending. Repeat food and coffee show up under Frequent spend instead, and never raise bill alerts. Monthly cost normalizes quarterly/yearly charges to a per-month figure." align="left" fixed />
        </div>
        {data.count > 0 && (
          <div className="text-right shrink-0">
            <p className="text-sm font-bold text-gray-900 dark:text-slate-100 tabular-nums whitespace-nowrap">{formatAmount(data.monthlyTotal)}<span className="text-xs font-normal text-gray-400">/mo</span></p>
            <p className="text-xs text-gray-400">{data.count} recurring</p>
          </div>
        )}
      </div>

      {data.alerts?.length > 0 && (
        <div className="px-5 pt-3 space-y-1.5">
          {data.alerts.map((a, i) => (
            <div key={i} className={`flex items-center justify-between gap-3 text-xs rounded-lg px-3 py-2 ${a.type === 'missing'
              ? 'bg-amber-50 dark:bg-amber-950/30 text-amber-700 dark:text-amber-400'
              : 'bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-400'}`}>
              <span>{a.type === 'missing'
                ? `⏰ ${cap(a.merchant)} usually charges ~${formatAmount(a.expected)} by now — nothing posted yet`
                : `📈 ${cap(a.merchant)} went up ${a.pct}% — ${formatAmount(a.from)} → ${formatAmount(a.to)}`}</span>
              {a.type === 'missing' && <LogBillButton merchant={a.merchant} category={a.category} amount={a.expected} />}
            </div>
          ))}
        </div>
      )}

      {data.count > 0 && (
        <ul className="p-5 pt-3 divide-y divide-gray-100 dark:divide-slate-800">
          {data.recurring.map((r, i) => (
            <li key={i} className="flex items-center gap-3 py-2.5 first:pt-0">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-gray-800 dark:text-slate-200 truncate">{cap(r.merchant)}</p>
                <p className="text-xs text-gray-400 dark:text-slate-500">
                  {cap(r.category)} · {billCadenceLabel(r.cadence, r.intervalDays)} · {dueLabel(r.nextDue)}
                </p>
                {/* What it used to cost. Only rendered once the price has actually moved. */}
                {r.priceHistory?.length > 1 && (
                  <p className="text-xs text-gray-400 dark:text-slate-500 tabular-nums truncate">
                    {r.priceHistory.map((l) => formatAmount(l.amount)).join(' \u2192 ')}
                  </p>
                )}
              </div>
              <div className="text-right shrink-0 tabular-nums">
                <p className="text-sm font-bold text-gray-900 dark:text-slate-100 whitespace-nowrap">{formatAmount(r.typicalAmount)}</p>
                {r.cadence !== 'monthly' && (
                  <p className="text-xs text-gray-400 whitespace-nowrap">≈{formatAmount(r.monthlyEquivalent)}/mo</p>
                )}
              </div>
              <LogBillButton merchant={r.merchant} category={r.category} amount={r.typicalAmount} />
            </li>
          ))}
        </ul>
      )}

      {/* Habits, not bills — repeats that land more often than monthly. No due
          dates and no missing-bill alerts: they are spending patterns, not commitments. */}
      {frequent.length > 0 && (
        <div className="px-5 pb-5 pt-3 border-t border-gray-100 dark:border-slate-800">
          <div className="flex items-center justify-between gap-3 mb-1">
            <h3 className="text-xs font-bold uppercase tracking-wide text-gray-500 dark:text-slate-400">Frequent spend</h3>
            <p className="text-xs text-gray-400 tabular-nums whitespace-nowrap">≈{formatAmount(data.frequentMonthlyTotal)}/mo</p>
          </div>
          <p className="text-xs text-gray-400 dark:text-slate-500 mb-2">Habits that repeat more often than monthly — not treated as bills.</p>
          <ul className="divide-y divide-gray-100 dark:divide-slate-800">
            {frequent.map((r, i) => (
              <li key={i} className="flex items-center gap-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-gray-800 dark:text-slate-200 truncate">{cap(r.merchant)}</p>
                  <p className="text-xs text-gray-400 dark:text-slate-500">
                    {cap(r.category)} · {cadenceLabel(r.cadence, r.intervalDays)} · {r.occurrences}×
                  </p>
                </div>
                <div className="text-right shrink-0 tabular-nums">
                  <p className="text-sm font-bold text-gray-900 dark:text-slate-100 whitespace-nowrap">{formatAmount(r.typicalAmount)}</p>
                  <p className="text-xs text-gray-400 whitespace-nowrap">≈{formatAmount(r.monthlyEquivalent)}/mo</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}


// Same month last year. Currency leads and the percentage trails it, because a
// percentage on a near-empty baseline month says more about the baseline.
function YearOverYearCard({ data }) {
  const formatAmount = useFormatAmount();
  if (!data?.available) return null;

  const pct = (now, before) => (before > 0 ? Math.round((now / before - 1) * 100) : null);
  const spendPct = pct(data.spend, data.baselineSpend);
  const tone = (delta) => (delta > 0
    ? 'text-rose-600 dark:text-rose-400'
    : delta < 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-gray-400');
  const signed = (delta) => `${delta > 0 ? '+' : delta < 0 ? '\u2212' : ''}${formatAmount(Math.abs(delta))}`;

  return (
    <div id="year-over-year" className="bg-white dark:bg-slate-900 rounded-2xl border border-gray-200 dark:border-slate-700 shadow-sm overflow-hidden mb-6">
      <div className="px-5 pt-4 pb-3 border-b border-gray-100 dark:border-slate-800 flex items-center gap-2 min-w-0">
        <h2 className="text-base font-bold text-gray-900 dark:text-slate-100">📅 A year apart</h2>
        <Tooltip text="Two complete months compared: the month shown against the same month a year earlier. A seasonal habit moves the month-to-month figure every year, so last year's same month is the baseline that holds still. Savings-group categories are left out, since money moved to savings is not spent. Small moves are hidden." align="left" fixed />
      </div>

      <div className="px-5 py-4">
        <p className="text-xs text-gray-400 dark:text-slate-500 mb-3">{data.monthLabel} vs {data.baselineLabel}</p>

        <div className="grid grid-cols-2 gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400">Spending</p>
            <p className="text-lg font-bold text-gray-900 dark:text-slate-100 tabular-nums">{formatAmount(data.spend)}</p>
            <p className={`text-xs tabular-nums ${tone(data.spendDelta)}`}>
              {signed(data.spendDelta)}{spendPct !== null && ` (${spendPct > 0 ? '+' : ''}${spendPct}%)`}
            </p>
            <p className="text-xs text-gray-400 dark:text-slate-500 tabular-nums">was {formatAmount(data.baselineSpend)}</p>
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-slate-400">Income</p>
            <p className="text-lg font-bold text-gray-900 dark:text-slate-100 tabular-nums">{formatAmount(data.income)}</p>
            <p className={`text-xs tabular-nums ${tone(-data.incomeDelta)}`}>{signed(data.incomeDelta)}</p>
            <p className="text-xs text-gray-400 dark:text-slate-500 tabular-nums">was {formatAmount(data.baselineIncome)}</p>
          </div>
        </div>

        {data.movers.length > 0 && (
          <ul className="mt-4 pt-3 border-t border-gray-100 dark:border-slate-800 divide-y divide-gray-100 dark:divide-slate-800">
            {data.movers.map((m) => (
              <li key={m.category} className="flex items-center gap-3 py-2 first:pt-0">
                <p className="text-sm text-gray-700 dark:text-slate-300 truncate flex-1">{cap(m.category)}</p>
                <div className="text-right shrink-0 tabular-nums">
                  <p className={`text-sm font-semibold whitespace-nowrap ${tone(m.delta)}`}>{signed(m.delta)}</p>
                  <p className="text-xs text-gray-400 whitespace-nowrap">{formatAmount(m.baselineTotal)} → {formatAmount(m.total)}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function SectionSkeleton() {
  return (
    <div className="p-5 space-y-3 animate-pulse">
      <SkeletonLine className="h-3 w-full" />
      <SkeletonLine className="h-3 w-3/4" />
      <SkeletonBox className="h-24 w-full rounded-xl" />
    </div>
  );
}

function Section({ id, title, subtitle, tooltip, tag, headerRight, children, loading, failed, onRetry }) {
  return (
    <div id={id} className="bg-white dark:bg-slate-900 rounded-2xl border border-gray-200 dark:border-slate-700 shadow-sm overflow-hidden">
      <div className="px-5 pt-4 pb-3 border-b border-gray-100 dark:border-slate-800">
        <div className="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
          <div className="flex items-center gap-2 min-w-0 w-full sm:flex-1">
            <h2 className="text-base font-bold text-gray-900 dark:text-slate-100 whitespace-nowrap">{title}</h2>
            {tag && (
              <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-teal-100 dark:bg-teal-950/50 text-teal-700 dark:text-teal-400 shrink-0">
                {tag}
              </span>
            )}
            {tooltip && <Tooltip text={tooltip} align="left" fixed />}
          </div>
          {headerRight && <div className="shrink-0">{headerRight}</div>}
        </div>
        {subtitle && <p className="text-xs text-gray-500 dark:text-slate-400 mt-0.5">{subtitle}</p>}
      </div>
      {loading ? <SectionSkeleton /> : failed ? <LoadFailed what="this section" onRetry={onRetry} /> : children}
    </div>
  );
}


const getLedgerSummary = () =>
  getTransactions({ month: new Date().toLocaleDateString('sv').slice(0, 7), scope: 'all', limit: 1 });

export default function InsightsPage() {
  const toast = useToast();
  const [runway,     setRunway]     = useState(null);
  const [ledger,     setLedger]     = useState(null); // { total, monthlyBudget }: every entry counted, and this month's budget
  const [explain,    setExplain]    = useState(null);
  const [health,     setHealth]     = useState(null);
  const [recurring,  setRecurring]  = useState(null);
  const [anomaly,    setAnomaly]    = useState(null);
  const [yoy,        setYoy]        = useState(null);
  const [ml,           setMl]           = useState(null);
  const [mlMeta,       setMlMeta]       = useState(null); // { ts, fromCache }
  const [mlStale,      setMlStale]      = useState(false);
  const [mlUnavailable, setMlUnavailable] = useState(false);
  const [groups,       setGroups]       = useState(null);
  const [reclassifying, setReclassifying] = useState(false);
  const [movingCategory, setMovingCategory] = useState(null); // category name being moved
  const [groupBudgets, setGroupBudgets] = useState(null);
  const [savingGroupBudget, setSavingGroupBudget] = useState(null);
  const [loading,      setLoading]      = useState({ runway: true, ledger: true, explain: true, recurring: true, anomaly: true, yoy: true, ml: true, groups: true });
  const [refreshing,   setRefreshing]   = useState(false);
  const [failed,       setFailed]       = useState({}); // loader key → true
  const [mixDrill,     setMixDrill]     = useState(null);   // { label, categories }
  const [mixTxns,      setMixTxns]      = useState([]);
  const [mixLoading,   setMixLoading]   = useState(false);
  const [dismissals,   setDismissals]   = useState([]);

  const openMixDrilldown = async (segment) => {
    setMixDrill(segment);
    setMixTxns([]);
    setMixLoading(true);
    const now   = new Date();
    const pad   = (n) => String(n).padStart(2, '0');
    const start = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-01`;
    const end   = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate())}`;
    const wanted = new Set((segment.categories || []).map(c => String(c).toLowerCase()));
    try {
      const res = await getRangeTransactions(start, end);
      setMixTxns(
        (res.data?.transactions ?? [])
          .filter(t => t.type === 'expense' && wanted.has(String(t.category ?? '').toLowerCase()))
          .sort((a, b) => new Date(b.time) - new Date(a.time)),
      );
    } catch {
      setMixDrill(d => d && { ...d, failed: true });
    } finally {
      setMixLoading(false);
    }
  };

  const applyMlResult = useCallback((data) => {
    setMl(data);
    setMlMeta({ ts: data.generatedAt, fromCache: data.fromCache });
    setMlStale(!!data.stale);
    setMlUnavailable(!!data.unavailable);
  }, []);

  const load = useCallback((keys) => {
    const loaders = {
      runway:     [getRunway,         setRunway],
      ledger:     [getLedgerSummary,  setLedger],
      explain:    [getExplainability, setExplain],
      recurring:  [getRecurring,      setRecurring],
      yoy:        [getYearOverYear,   setYoy],
      anomaly:    [getAnomalies,      setAnomaly],
      ml:         [getMLInsights,     applyMlResult],
      groups:     [getGroupSummary,   setGroups],
      budgets:    [getGroupBudgets,   setGroupBudgets],
      health:     [getGamificationSummary, (data) => setHealth(data?.health)],
      dismissals: [getInsightDismissals,   (data) => setDismissals(data?.dismissals ?? [])],
    };
    const mark = (value) => (prev) => ({ ...prev, ...Object.fromEntries((keys ?? Object.keys(loaders)).map(k => [k, value])) });
    setLoading(mark(true));
    setFailed(mark(false));
    (keys ?? Object.keys(loaders)).forEach(async (key) => {
      const [fetchData, apply] = loaders[key];
      try {
        apply((await fetchData()).data);
      } catch {
        setFailed(prev => ({ ...prev, [key]: true }));
      } finally {
        setLoading(prev => ({ ...prev, [key]: false }));
      }
    });
  }, [applyMlResult]);

  useEffect(() => {
    load();
    classifyAllCategories().catch(() => {});
  }, [load]);

  // The save already worked by now, so a failure here is a failed load, not a failed save.
  const reloadAfterSave = async (key, fetchData, apply) => {
    let ok = true;
    try { apply((await fetchData()).data); } catch { ok = false; }
    setFailed(prev => ({ ...prev, [key]: !ok }));
  };

  const handleReclassify = async () => {
    setReclassifying(true);
    try {
      await classifyAllCategories();
      invalidateSavingsCategories();
      await reloadAfterSave('groups', getGroupSummary, setGroups);
    } catch (err) {
      toast(err.message || 'Could not re-classify your categories', 'error');
    } finally {
      setReclassifying(false);
    }
  };

  const handleMoveCategory = async (categoryId, newGroup) => {
    setMovingCategory(categoryId);
    try {
      await setCategoryGroup(categoryId, newGroup);
      invalidateSavingsCategories();
      await reloadAfterSave('groups', getGroupSummary, setGroups);
    } catch (err) {
      toast(err.message || 'Could not move the category', 'error');
    } finally {
      setMovingCategory(null);
    }
  };

  const handleSaveGroupBudget = async (group, amount) => {
    setSavingGroupBudget(group);
    try {
      await setGroupBudget(group, amount);
      await reloadAfterSave('budgets', getGroupBudgets, setGroupBudgets);
      return true;
    } catch (err) {
      toast(err.message || 'Could not save the cap', 'error');
      return false;
    } finally {
      setSavingGroupBudget(null);
    }
  };

  const reloadDismissals = () =>
    getInsightDismissals()
      .then(res => setDismissals(res.data?.dismissals ?? []))
      .catch(() => {});

  const reloadExplain = () =>
    getExplainability().then(res => setExplain(res.data)).catch(() => {});

  const applyDismissalChange = () => Promise.all([reloadDismissals(), reloadExplain()]);

  const handleDismissInsight = async ({ kind, subject, reason }) => {
    await dismissInsight({ kind, subject, reason });
    await applyDismissalChange();
  };

  const handleRestoreInsight = async (id) => {
    await restoreInsight(id);
    await applyDismissalChange();
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      const res = await refreshMLInsights();
      applyMlResult(res.data);
      setFailed(prev => ({ ...prev, ml: false }));
    } catch {
      setFailed(prev => ({ ...prev, ml: true }));
    } finally {
      setRefreshing(false);
    }
  };

  const feedLoading = loading.runway || loading.explain || loading.anomaly || loading.ml;
  const mlAvailable = ml && !mlUnavailable;
  const failedKeys  = Object.keys(failed).filter(key => failed[key]);

  const mlHeaderRight = (
    <RefreshButton
      generatedAt={mlMeta}
      onRefresh={handleRefresh}
      loading={refreshing}
      stale={mlStale}
    />
  );

  return (
    <>
      <div>
        <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 pb-24 md:pb-6">
          <h1 className="text-xl font-bold text-gray-900 dark:text-slate-100 mb-0.5">Insights</h1>
          <p className="text-sm text-gray-500 dark:text-slate-400 mb-6">Your finances, translated into plain language</p>

          {failedKeys.length > 0 && (
            <div className="rounded-2xl border border-gray-200 bg-white shadow-sm mb-6">
              <LoadFailed what="all of your insights" onRetry={() => load(failedKeys)} />
            </div>
          )}

          {health?.score != null && <HealthScoreCard health={health} />}

          <CashFlowCard
            runway={runway}
            loading={loading.runway || loading.ledger}
            empty={ledger?.total === 0}
            budget={ledger?.monthlyBudget ?? null}
            forecast={ml?.forecast}
            mlLoading={loading.ml}
            mlAvailable={mlAvailable}
            headerRight={mlHeaderRight}
          />

          <InsightFeed
            explain={explain} runway={runway} anomaly={anomaly} ml={ml} recurring={recurring}
            loading={feedLoading}
            dismissals={dismissals}
            onDismiss={handleDismissInsight}
            onRestore={handleRestoreInsight}
          />

          {explain?.volatilityBreakdown && <SpendingMixBar data={explain.volatilityBreakdown} onSegmentClick={openMixDrilldown} />}

          {groupBudgets && <GroupBudgetCaps data={groupBudgets} onSave={handleSaveGroupBudget} savingGroup={savingGroupBudget} />}

          {(recurring?.count > 0 || recurring?.frequent?.length > 0) && <RecurringCard data={recurring} />}

          {yoy?.available && <YearOverYearCard data={yoy} />}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">

            {/* Where It's Going */}
            <div className="lg:col-span-2">
              <Section
                id="where-its-going"
                title="🧠 Where It's Going"
                subtitle="Top categories driving your spending this month"
                tooltip="Your top expense categories sorted by total. Changes are shown in money against the 30 days before — a percentage only when the two totals compare directly. Categories you only buy from occasionally get no change at all."
                loading={loading.explain}
                failed={failed.explain}
                onRetry={() => load(['explain'])}
              >
                {explain && (explain.topCategories?.length > 0
                  ? <ExplainCard data={explain} />
                  : <div className="p-8 text-center text-sm text-gray-500">No spending data this month yet.</div>
                )}
              </Section>
            </div>

            {/* Spending by Category Group */}
            <div className="lg:col-span-2">
              <Section
                title="📂 Spending by Group"
                subtitle="How your expenses break down by life category — essential, discretionary, savings, and more"
                loading={loading.groups}
                failed={failed.groups}
                onRetry={() => load(['groups'])}
              >
                <GroupBreakdown data={groups} onReclassify={handleReclassify} reclassifying={reclassifying} onMoveCategory={handleMoveCategory} movingCategory={movingCategory} />
              </Section>
            </div>

            {/* Spending Alerts — ML or rule-based fallback */}
            <div id="spending-alerts" className="lg:col-span-2">
              <Section
                title="🚨 Spending Alerts"
                subtitle={mlAvailable ? "Transactions that stand out from your normal pattern — ranked by how unusual they are" : "Transactions higher than your usual or brand-new categories"}
                tag={mlAvailable ? 'Smart' : undefined}
                headerRight={mlAvailable ? mlHeaderRight : undefined}
                tooltip={mlAvailable
                  ? "Each transaction is compared with the typical amount you spend in that category. It is flagged when it is much larger than usual, and categories that vary a lot need a bigger jump."
                  : "A transaction is flagged if its amount is 2× higher than your category average, or if it's a category you've never used before."}
                loading={mlAvailable ? loading.ml : loading.anomaly}
                failed={!mlAvailable && failed.anomaly}
                onRetry={() => load(['anomaly'])}
              >
                {mlAvailable
                  ? <MLAnomalyList data={ml} />
                  : anomaly && <RuleBasedAnomalyList data={anomaly} />
                }
              </Section>
            </div>

          </div>
        </main>
      </div>

      {mixDrill && (
        <TransactionDrilldownModal
          title={`${mixDrill.label} spending`}
          subtitle="This month"
          transactions={mixTxns}
          loading={mixLoading}
          failed={mixDrill.failed}
          emptyText="No transactions in this part of the mix."
          onClose={() => setMixDrill(null)}
        />
      )}
    </>
  );
}
