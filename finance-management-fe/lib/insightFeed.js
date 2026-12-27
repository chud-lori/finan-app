// @ts-check
import { capitalizeFirst as cap } from './format';

/**
 * The analytics payloads this module reads, narrowed to the fields it touches.
 * @typedef {(amount: number) => string} FormatAmount
 * @typedef {{ category: string, total: number, count: number, pct: number, prevTotal: number,
 *   windowKind: string, windowTotal: number, baseline: number|null, baselineMonths: number|null,
 *   delta: number|null, lumpy: boolean, volatility: string }} ExplainCategory
 * @typedef {{ totalOutcome?: number, summary?: string, topCategories?: ExplainCategory[],
 *   rolling?: { days?: number, currentTotal?: number, priorTotal?: number } }} Explain
 * @typedef {{ id?: string, category?: string|null, amount?: number|null, description?: string }} Alert
 * `runwayDays` is null when the balance stays above zero for all of `horizonDays`.
 * @typedef {{ status: string, regularIncome: boolean, currentBalance: number, discretionaryDaily: number,
 *   runwayDays: number|null, horizonDays: number,
 *   projection: { horizonDays: number, bills: { amount: number }[] } }} Runway
 * `over_budget`, `variance` and `pct_of_budget` are set only for a user who has a budget.
 * @typedef {{ available?: boolean, forecast?: number, budget?: number|null, trend?: string,
 *   over_budget?: boolean, variance?: number, pct_of_budget?: number }} Forecast
 * @typedef {{ unavailable?: boolean, anomalies?: Alert[], forecast?: Forecast }} MlInsight
 * @typedef {{ count?: number, anomalies?: Alert[] }} AnomalyReport
 * One recurring alert; `expected` rides on a `missing`, `from`/`to`/`pct` on a `price_up`.
 * @typedef {{ type: string, merchant: string, category?: string, expected?: number,
 *   from?: number, to?: number, pct?: number }} RecurringAlert
 * @typedef {{ count: number, monthlyTotal: number, alerts: RecurringAlert[] }} Recurring
 * @typedef {{ value: number|null, kind: string, periods: number|null, txCount: number|null }} InsightBaseline
 * One feed row. Every branch below fills all of it; `key` is stamped on by `add`.
 * @typedef {{ kind: string, subject: string, level: string, icon: string, text: string,
 *   amountAtStake: number, baseline: InsightBaseline, anchor: string, cta: string,
 *   key?: string }} Insight
 * @typedef {{ amount: number, rising: boolean, pct: number, badge: string, against: string,
 *   range: string, pctSuffix: string, baseline: InsightBaseline }} ChangeDetail
 */

export const MATERIALITY_FLOOR = {
  shareOfSpend: 0.02,
  /** @param {Explain|null|undefined} explain @returns {number} */
  denominator(explain) {
    return Math.max(
      explain?.rolling?.currentTotal ?? 0,
      explain?.rolling?.priorTotal ?? 0,
      explain?.totalOutcome ?? 0,
    );
  },
  /** @param {Explain|null|undefined} explain @returns {number} */
  of(explain) {
    return this.denominator(explain) * this.shareOfSpend;
  },
};

export const FEED_SIZE = 5;
export const ONE_OFF_MIN_PCT_OF_MONTH = 10;

/** @type {Record<string, number>} */
const SEVERITY_ORDER = { danger: 0, warn: 1, good: 2, info: 3 };
const STABLE_BASELINE_CLASSES = new Set(['fixed', 'semi']);
const ALERT_EXPLAINS_SHARE = 0.5;

/** @param {{ kind?: string|null, subject?: string|null }|null|undefined} insight */
export const insightKey = (insight) =>
  `${insight?.kind ?? 'unknown'}:${String(insight?.subject ?? '').toLowerCase()}`;

/** @param {AnomalyReport|null|undefined} anomaly @param {MlInsight|null|undefined} ml @returns {Alert[]} */
export const listedAlerts = (anomaly, ml) =>
  (ml && !ml.unavailable ? ml.anomalies : anomaly?.anomalies) ?? [];

/** @param {string|null|undefined} category @param {Alert[]|null|undefined} alerts @returns {Alert|null} */
export const biggestAlertIn = (category, alerts) =>
  (alerts ?? [])
    .filter(a => (a.category ?? '').toLowerCase() === (category ?? '').toLowerCase())
    .reduce((biggest, a) => (biggest && (biggest.amount ?? 0) >= (a.amount ?? 0) ? biggest : a), /** @type {Alert|null} */ (null));

/** @param {ExplainCategory|null|undefined} category @returns {number} */
const windowTotalOf = (category) => category?.windowTotal ?? category?.total ?? 0;

/** @param {ExplainCategory|null|undefined} category @returns {number} */
export const moneyAtStake = (category) => {
  const baseline = category?.baseline;
  if (baseline == null || baseline <= 0) return 0;
  return Math.abs(Math.round(windowTotalOf(category) - baseline));
};

/**
 * @param {ExplainCategory|null|undefined} category
 * @param {FormatAmount} formatAmount
 * @returns {ChangeDetail|null}
 */
export function formatChange(category, formatAmount) {
  const baseline = category?.baseline;
  if (category?.delta == null || baseline == null || baseline <= 0) return null;
  const rolling = category.windowKind === 'rolling-30d';
  const change = Math.round(windowTotalOf(category) - baseline);
  const rising = change >= 0;
  return {
    amount: moneyAtStake(category),
    rising,
    pct: category.delta,
    badge: `${rising ? '+' : '−'}${formatAmount(Math.abs(change))}`,
    against: rolling ? 'vs the 30 days before' : 'vs last month',
    range: `${formatAmount(baseline)} → ${formatAmount(windowTotalOf(category))}`,
    pctSuffix: STABLE_BASELINE_CLASSES.has(category.volatility)
      ? ` (${rising ? '+' : '−'}${Math.abs(category.delta)}%)`
      : '',
    baseline: {
      value: baseline,
      kind: rolling ? 'previous-30-days' : 'previous-month',
      periods: rolling ? 1 : (category.baselineMonths ?? null),
      txCount: category.count ?? null,
    },
  };
}

/** @param {number} amount @param {number} floor */
const materialityBand = (amount, floor) =>
  floor > 0 && amount > 0 ? Math.floor(Math.log10(amount / floor)) : 0;

/** @param {Insight[]|null|undefined} insights @param {number} floor @param {number} [limit] @returns {Insight[]} */
export const selectTopInsights = (insights, floor, limit = FEED_SIZE) =>
  (insights ?? [])
    .filter(i => Number.isFinite(i.amountAtStake) && i.amountAtStake >= floor)
    .sort((a, b) =>
      materialityBand(b.amountAtStake, floor) - materialityBand(a.amountAtStake, floor) ||
      (SEVERITY_ORDER[a.level] ?? 3) - (SEVERITY_ORDER[b.level] ?? 3) ||
      b.amountAtStake - a.amountAtStake)
    .slice(0, limit);

/** @param {Runway} runway @returns {number} */
const monthlyOutgoings = ({ discretionaryDaily, projection }) =>
  discretionaryDaily * 30 + projection.bills.reduce((sum, b) => sum + b.amount, 0) * 30 / projection.horizonDays;

/** @param {ExplainCategory} category @param {ChangeDetail} change */
const changeLine = (category, change) =>
  `${cap(category.category)} ${change.badge} ${change.against}: ${change.range}${change.pctSuffix}`;

/** @param {ExplainCategory} category @param {string} kind @returns {InsightBaseline} */
const categoryBaseline = (category, kind) => ({
  value: category.prevTotal ?? null,
  kind,
  periods: category.baselineMonths ?? null,
  txCount: category.count ?? null,
});

/**
 * @param {Explain|null|undefined} explain
 * @param {Runway|null|undefined} runway
 * @param {AnomalyReport|null|undefined} anomaly
 * @param {MlInsight|null|undefined} ml
 * @param {Recurring|null|undefined} recurring
 * @param {FormatAmount} formatAmount
 * @returns {Insight[]}
 */
export function buildInsights(explain, runway, anomaly, ml, recurring, formatAmount) {
  /** @type {Insight[]} */
  const insights = [];
  const daysElapsed = new Date().getDate();
  const alerts = listedAlerts(anomaly, ml);
  /** @param {Insight} insight */
  const add = (insight) => insights.push({ ...insight, key: insightKey(insight) });

  const miss = recurring?.alerts?.find(a => a.type === 'missing');
  if (miss) {
    add({
      kind: 'recurring-missing', subject: miss.merchant, level: 'warn', icon: '⏰',
      amountAtStake: miss.expected ?? recurring?.monthlyTotal ?? 0,
      baseline: { value: miss.expected ?? null, kind: 'recurring-charge', periods: 1, txCount: null },
      text: `${cap(miss.merchant)} usually charges about ${formatAmount(/** @type {number} */ (miss.expected))} around now but nothing has posted — check it didn't fail`,
      anchor: 'recurring', cta: 'See recurring',
    });
  }
  if (recurring && recurring.count > 0) {
    add({
      kind: 'recurring-total', subject: 'subscriptions', level: 'info', icon: '🔁',
      amountAtStake: recurring.monthlyTotal ?? 0,
      baseline: { value: recurring.monthlyTotal ?? null, kind: 'recurring-total', periods: 1, txCount: recurring.count },
      text: `You have ${recurring.count} recurring charge${recurring.count > 1 ? 's' : ''} totalling about ${formatAmount(recurring.monthlyTotal)} a month`,
      anchor: 'recurring', cta: 'See recurring',
    });
  }

  const outgoings = runway ? monthlyOutgoings(runway) : 0;
  if (runway && outgoings > 0) {
    const { status, runwayDays, currentBalance } = runway;
    const line = {
      kind: 'runway', subject: 'balance', amountAtStake: Math.max(Math.abs(currentBalance), outgoings),
      baseline: { value: runway.discretionaryDaily, kind: 'daily-burn', periods: 30, txCount: null },
      anchor: 'runway', cta: 'See runway',
    };
    const days = `${runwayDays ?? `at least ${runway.horizonDays}`} day${runwayDays === 1 ? '' : 's'}`;
    const counting = `counting your everyday spending, the bills due and ${runway.regularIncome ? 'your usual income' : 'no new income'}`;
    // The tone is the card's own status, so the feed never warns under a card that says on track.
    if (status === 'negative' && currentBalance <= 0) {
      add({ ...line, level: 'danger', icon: '🔥', text: 'Your balance has nothing left in it. Pause any spending that can wait' });
    } else if (status === 'negative' && runwayDays != null) {
      add({ ...line, level: 'danger', icon: '🔥', text: `Your balance runs out in ${days}, ${counting}` });
    } else if (status === 'tight') {
      add({ ...line, level: 'warn', icon: '⚡', text: `Your balance runs out in ${days}, ${counting}. Consider cutting back` });
    } else if (status === 'healthy' && !runway.regularIncome && (runwayDays ?? runway.horizonDays) > 90) {
      // Silent with regular income: the balance nearly always lasts then, and saying so pushes real warnings down.
      add({ ...line, level: 'good', icon: '✅', cta: 'See details', text: `Your balance lasts ${days}, ${counting}` });
    }
  }

  if (ml?.forecast?.available) {
    // `available` is the payload's own promise that the forecast numbers are there.
    const f = /** @type {Required<Forecast>} */ (ml.forecast);
    const forecast = {
      kind: 'forecast', subject: 'month',
      baseline: { value: f.budget ?? null, kind: 'budget', periods: 1, txCount: null },
      anchor: 'forecast', cta: 'See forecast',
    };
    if (f.over_budget) {
      add({ ...forecast, level: 'danger', icon: '📊', amountAtStake: Math.abs(f.variance ?? 0), text: `You're on pace to overspend your budget by ${formatAmount(Math.abs(f.variance ?? 0))} this month` });
    } else if (f.pct_of_budget >= 85) {
      add({ ...forecast, level: 'warn', icon: '📊', amountAtStake: f.forecast ?? 0, text: `You'll spend about ${formatAmount(f.forecast)} — ${f.pct_of_budget}% of your monthly budget — at this rate` });
    } else if (f.trend === 'accelerating') {
      add({ ...forecast, level: 'warn', icon: '📈', amountAtStake: f.forecast ?? 0, text: `Your spending is accelerating — you're heading for about ${formatAmount(f.forecast)} this month` });
    } else if (f.trend === 'decelerating') {
      add({ ...forecast, level: 'good', icon: '📉', amountAtStake: f.forecast ?? 0, text: `Your spending is slowing down — you're heading for about ${formatAmount(f.forecast)} this month` });
    }
  }

  if (alerts.length > 0) {
    const flagged = alerts.reduce((sum, a) => sum + (a.amount ?? 0), 0);
    add({
      kind: 'anomaly-count', subject: 'month', level: 'warn', icon: '🚨',
      amountAtStake: flagged,
      baseline: { value: flagged, kind: 'flagged-transactions', periods: 1, txCount: alerts.length },
      text: `${alerts.length} unusual transaction${alerts.length > 1 ? 's' : ''} this month, ${formatAmount(flagged)} in total — outside your normal pattern`,
      anchor: 'spending-alerts', cta: 'See transactions',
    });
  }

  (explain?.topCategories ?? []).forEach((c, i, ranked) => {
    const fixed = c.volatility === 'fixed';
    const change = formatChange(c, formatAmount);
    const alert = biggestAlertIn(c.category, alerts);

    if (!fixed && c.pct >= 35) {
      add({
        kind: 'category-concentration', subject: c.category, level: 'warn', icon: '⚠️',
        amountAtStake: c.total, baseline: categoryBaseline(c, 'month-total'),
        text: `${formatAmount(c.total)} of this month went to ${cap(c.category)} — ${c.pct}% on a single category`,
        anchor: 'where-its-going', cta: 'See breakdown',
      });
    } else if (fixed && c.pct >= 40) {
      add({
        kind: 'category-fixed-base', subject: c.category, level: 'info', icon: '🏠',
        amountAtStake: c.total, baseline: categoryBaseline(c, 'month-total'),
        text: `${cap(c.category)} is ${formatAmount(c.total)}, ${c.pct}% of your spending — your fixed monthly base`,
        anchor: 'where-its-going', cta: 'See breakdown',
      });
    }

    const alreadyInSpendingAlerts = change && alert && (alert.amount ?? 0) >= ALERT_EXPLAINS_SHARE * change.amount;
    // `change` exists only where `delta` is a number, which the nullable field cannot prove.
    if (change && !alreadyInSpendingAlerts) {
      const move = {
        kind: 'category-change', subject: c.category, amountAtStake: change.amount,
        baseline: change.baseline, anchor: 'where-its-going', cta: 'See breakdown',
      };
      if (fixed) {
        if (Math.abs(/** @type {number} */ (c.delta)) >= 10) add({ ...move, level: 'info', icon: '🏠', text: `${changeLine(c, change)} — new baseline?` });
      } else if (/** @type {number} */ (c.delta) >= 40) {
        add({ ...move, level: 'danger', icon: '📈', text: `${changeLine(c, change)} — a place you can trim` });
      } else if (/** @type {number} */ (c.delta) >= 25) {
        add({ ...move, level: 'warn', icon: '📈', text: `${changeLine(c, change)} — worth watching` });
      } else if (/** @type {number} */ (c.delta) <= -25) {
        add({ ...move, level: 'good', icon: '📉', text: `${changeLine(c, change)} — great progress` });
      }
    }

    if (c.lumpy && c.count === 1 && c.pct >= ONE_OFF_MIN_PCT_OF_MONTH) {
      add({
        kind: 'category-one-off', subject: c.category, level: 'info', icon: '🧾',
        amountAtStake: c.total, baseline: categoryBaseline(c, 'none'),
        text: `${cap(c.category)} is ${formatAmount(c.total)} this month, all from one purchase — a one-off, not a new habit`,
        anchor: alert ? 'spending-alerts' : 'where-its-going',
        cta: alert ? 'See the transaction' : 'See breakdown',
      });
    }

    if (c.count >= 10) {
      add({
        kind: 'category-frequency', subject: c.category, level: 'info', icon: '🔁',
        amountAtStake: c.total, baseline: categoryBaseline(c, 'month-total'),
        text: `${c.count} ${cap(c.category)} transactions this month totalling ${formatAmount(c.total)} — avg ${(c.count / daysElapsed).toFixed(1)}/day`,
        anchor: 'where-its-going', cta: 'See breakdown',
      });
    }
    if (!fixed && c.pct >= 20 && c.pct < 35 && (!change || Math.abs(/** @type {number} */ (c.delta)) < 25)) {
      add({
        kind: 'category-top-expense', subject: c.category, level: 'info', icon: '📊',
        amountAtStake: c.total, baseline: categoryBaseline(c, 'month-total'),
        text: `${cap(c.category)} is your ${i === 0 ? 'top expense' : `biggest expense after ${ranked.slice(0, i).map(b => cap(b.category)).join(' and ')}`} at ${formatAmount(c.total)}, ${c.pct}% of total spending`,
        anchor: 'where-its-going', cta: 'See breakdown',
      });
    }
  });

  return insights;
}
