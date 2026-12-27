// @ts-check

/**
 * One name and one colour per spending group, for every screen that draws them.
 * @type {Record<string, { label: string, color: string, badge: string }>}
 */
export const SPENDING_GROUPS = {
  essential:     { label: 'Essential',     color: '#6366f1', badge: 'bg-indigo-100 text-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-300' },
  discretionary: { label: 'Discretionary', color: '#f59e0b', badge: 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-400' },
  savings:       { label: 'Savings',       color: '#10b981', badge: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-400' },
  social:        { label: 'Social',        color: '#a855f7', badge: 'bg-purple-100 text-purple-700 dark:bg-purple-900/40 dark:text-purple-300' },
  income:        { label: 'Income',        color: '#3b82f6', badge: 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-400' },
  other:         { label: 'Other',         color: '#94a3b8', badge: 'bg-gray-100 text-gray-600 dark:bg-slate-800 dark:text-slate-400' },
};
