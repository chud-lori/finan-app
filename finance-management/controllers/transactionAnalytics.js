const crypto = require('crypto');
const moment = require('moment-timezone');
const mongoose = require('mongoose');
// Returns tz if it's a valid IANA timezone, otherwise 'UTC'
const Balance = require('../models/balance.model');
const Transaction = require('../models/transaction.model');
const Category = require('../models/category.model');
const User = require('../models/user.model');
const logger = require("../helpers/logger");
const cache = require('../helpers/cache');
const { refreshSnapshot } = require('../helpers/snapshot');
const Snapshot = require('../models/snapshot.model');
const Preference = require('../models/preference.model');
const Budget = require('../models/budget.model');
const MLInsight = require('../models/mlinsight.model');
const { classifyVolatility, LUMPY_TX_PER_MONTH } = require('../helpers/spendingVolatility');
const { seasonalContext } = require('../helpers/seasonalRadar');
const { getSavingsCategoryNames } = require('../helpers/savingsCategories');
const { resolveMonthlyBudget } = require('../helpers/resolveBudget');
const { materialityFloor } = require('../helpers/materiality');
const { getDismissedSubjects } = require('../helpers/insightDismissals');
const { DEFAULT_UTILITY_CATEGORY_NAMES } = require('../helpers/seedDefaultCategories');
const nativeMl = require('../services/ml');
const nativeMlRecurring = require('../services/ml/recurring');
const { topMerchants } = require('../services/ml/merchants');
const NetWorthSnapshot = require('../models/netWorthSnapshot.model');
const { buildRecap } = require('../services/ml/recap');
const { buildYearRecap, rollUpCategories, MIN_MONTHS } = require('../services/ml/yearRecap');
const Goal = require('../models/goal.model');
const Project = require('../models/project.model');
const { computeRunway } = require('../services/ml/runway');
const { computeHealth } = require('./gamification');
// Fire-and-forget: drop the cached insight for the mutated month, and — when that month is inside
// the 6-month window the anomaly baselines are built from — the current month too.
// Anomaly means/stddevs are computed across 6 months, so editing a prior-month
// expense changes the current month's verdicts even though its own doc is untouched.
const validTz = require('../helpers/validTz');
const {
    MerchantsResponseDTO,
    BaseResponseDTO,
} = require('../dtos/transaction.dto');

const getAnalytics = async (req, res) => {
    try {
        const userId = req.user.id;
        const year   = parseInt(req.query.year)  || new Date().getFullYear();
        const month  = req.query.month ? parseInt(req.query.month) : null; // 1-12, null = yearly view
        const userTz = validTz(req.query.tz);

        const cacheParams = `${year}:${month ?? 'all'}:${userTz}`;
        const cacheVersion = cache.version(userId);
        const cached = cache.get(userId, 'analytics', cacheParams);
        if (cached) return res.status(200).json(cached);

        // Period window in the user's local timezone
        let periodStart, periodEnd;
        if (month) {
            const pad = String(month).padStart(2, '0');
            periodStart = moment.tz(`${year}-${pad}-01`, 'YYYY-MM-DD', userTz).startOf('month').toDate();
            periodEnd   = moment.tz(`${year}-${pad}-01`, 'YYYY-MM-DD', userTz).endOf('month').toDate();
        } else {
            periodStart = moment.tz(`${year}-01-01`, 'YYYY-MM-DD', userTz).startOf('year').toDate();
            periodEnd   = moment.tz(`${year}-12-31`, 'YYYY-MM-DD', userTz).endOf('year').toDate();
        }

        const [periodTxns, allTxns, cats] = await Promise.all([
            Transaction.find({ user: userId, time: { $gte: periodStart, $lte: periodEnd } }).lean(),
            // Whole ledger, because the yearly totals and the year list below are all-time. Only
            // these four fields are read from it, and the payload is what dominates the cost.
            Transaction.find({ user: userId }).select('time transaction_timezone type amount').lean(),
            // Semantic group per category, so the Money Flow view gets its middle
            // layer out of this payload instead of a second round trip.
            Category.find({ user: userId }).select('name group').lean(),
        ]);

        const groupOf = new Map(cats.map(c => [String(c.name).toLowerCase(), c.group || 'other']));

        // Category breakdown scoped to the selected period (expense only)
        // Group months in user's local timezone so Jan in Tokyo stays in Jan
        const buildCategories = (txns) => {
            const map = {};
            txns.filter(t => t.type === 'expense').forEach(t => {
                const cat = t.category;
                const mk  = moment(t.time).tz(t.transaction_timezone || userTz).format('YYYY-MM');
                if (!map[cat]) map[cat] = { category: cat, total: 0, months: new Set(), count: 0 };
                map[cat].total += t.amount;
                map[cat].months.add(mk);
                map[cat].count++;
            });
            return Object.values(map).map(c => ({
                category:     c.category,
                group:        groupOf.get(String(c.category).toLowerCase()) || 'other',
                total:        Math.round(c.total),
                count:        c.count,
                avgMonthly:   c.months.size > 0 ? Math.round(c.total / c.months.size) : 0,
                activeMonths: c.months.size,
            })).sort((a, b) => b.total - a.total);
        };

        const categories = buildCategories(periodTxns);

        // Monthly bars — only for yearly view
        // Use each transaction's own stored timezone so the bar reflects local time
        let monthly = null;
        if (!month) {
            monthly = Array.from({ length: 12 }, (_, i) => ({ month: i + 1, income: 0, expense: 0 }));
            periodTxns.forEach(t => {
                const m = moment(t.time).tz(t.transaction_timezone || userTz).month(); // 0-indexed
                if (t.type === 'income') monthly[m].income += t.amount;
                else monthly[m].expense += t.amount;
            });
        }

        // Month summary — only for monthly view
        let monthStats = null;
        if (month) {
            const income  = periodTxns.filter(t => t.type === 'income').reduce((s, t) => s + t.amount, 0);
            const expense = periodTxns.filter(t => t.type === 'expense').reduce((s, t) => s + t.amount, 0);
            monthStats = { income: Math.round(income), expense: Math.round(expense) };
        }

        // Yearly all-time summary — group in each transaction's own recorded timezone
        const yearlyMap = {};
        allTxns.forEach(t => {
            const y = moment(t.time).tz(t.transaction_timezone || userTz).year();
            if (!yearlyMap[y]) yearlyMap[y] = { year: y, income: 0, expense: 0 };
            if (t.type === 'income') yearlyMap[y].income += t.amount;
            else yearlyMap[y].expense += t.amount;
        });
        const yearly = Object.values(yearlyMap).sort((a, b) => a.year - b.year);

        const availableYears = [...new Set(allTxns.map(t => moment(t.time).tz(t.transaction_timezone || userTz).year()))].sort();

        const analyticsResponse = BaseResponseDTO.success('Analytics retrieved', {
            year, month,
            monthly,    // array[12] when yearly view, null when monthly
            monthStats, // { income, expense } when monthly view, null when yearly
            yearly,
            categories,
            availableYears,
        });
        cache.set(userId, 'analytics', cacheParams, analyticsResponse, cacheVersion);
        res.status(200).json(analyticsResponse);
    } catch (error) {
        logger.error(`Get analytics error: ${error.message}`);
        res.status(500).json(BaseResponseDTO.error('Internal server error'));
    }
};

// Top merchants for a period, computed on read. Nothing is stored: a merchant
// key is a derived view of the period's own descriptions, so a stored one would
// go stale the moment a description is edited.
const getMerchants = async (req, res) => {
    try {
        const userId = req.user.id;
        const yearRaw  = parseInt(req.query.year);
        const year     = Number.isInteger(yearRaw) && yearRaw >= 1970 && yearRaw <= 9999
            ? yearRaw : new Date().getFullYear();
        const monthRaw = parseInt(req.query.month);
        const month    = Number.isInteger(monthRaw) && monthRaw >= 1 && monthRaw <= 12 ? monthRaw : null;
        const limitRaw = parseInt(req.query.limit);
        const limit    = Number.isInteger(limitRaw) && limitRaw > 0 ? Math.min(limitRaw, 50) : 12;
        const userTz   = validTz(req.query.tz);

        const cacheParams = `${year}:${month ?? 'all'}:${limit}:${userTz}`;
        const cacheVersion = cache.version(userId);
        const cached = cache.get(userId, 'merchants', cacheParams);
        if (cached) return res.status(200).json(cached);

        // Same period window as getAnalytics — the two cards must agree.
        let periodStart, periodEnd;
        if (month) {
            const pad = String(month).padStart(2, '0');
            periodStart = moment.tz(`${year}-${pad}-01`, 'YYYY-MM-DD', userTz).startOf('month').toDate();
            periodEnd   = moment.tz(`${year}-${pad}-01`, 'YYYY-MM-DD', userTz).endOf('month').toDate();
        } else {
            periodStart = moment.tz(`${year}-01-01`, 'YYYY-MM-DD', userTz).startOf('year').toDate();
            periodEnd   = moment.tz(`${year}-12-31`, 'YYYY-MM-DD', userTz).endOf('year').toDate();
        }

        const [txns, savingsNames] = await Promise.all([
            Transaction.find({ user: userId, type: 'expense', time: { $gte: periodStart, $lte: periodEnd } })
                .select('amount category description time').lean(),
            getSavingsCategoryNames(userId),
        ]);

        const result = topMerchants(txns.map(t => ({
            id:          t._id.toString(),
            amount:      t.amount,
            category:    t.category,
            description: t.description,
            date:        moment(t.time).tz(t.transaction_timezone || userTz).format('YYYY-MM-DD'),
            type:        'expense',
        })), { savingsCategories: savingsNames, limit });

        const response = BaseResponseDTO.success('Merchants retrieved',
            new MerchantsResponseDTO(result, { year, month, limit }));
        cache.set(userId, 'merchants', cacheParams, response, cacheVersion);
        res.status(200).json(response);
    } catch (error) {
        logger.error(`Get merchants error: ${error.message}`);
        res.status(500).json(BaseResponseDTO.error('Internal server error'));
    }
};

const getAnomalies = async (req, res) => {
    try {
        const userTz = validTz(req.query.tz);
        const cacheParams = `${userTz}`;
        const cacheVersion = cache.version(req.user.id);
        const cached = cache.get(req.user.id, 'anomalies', cacheParams);
        if (cached) return res.status(200).json(cached);

        const now = moment().tz(userTz);
        const startOfMonth = now.clone().startOf('month').toDate();
        const threeMonthsAgo = now.clone().subtract(3, 'months').startOf('month').toDate();

        const [currentTxnsRaw, historicalTxnsRaw, priorCategoriesRaw, savingsNames, categories, snapshots] = await Promise.all([
            Transaction.find({ user: req.user.id, type: 'expense', time: { $gte: startOfMonth } }).lean(),
            Transaction.find({ user: req.user.id, type: 'expense', time: { $gte: threeMonthsAgo, $lt: startOfMonth } }).lean(),
            Transaction.distinct('category', { user: req.user.id, type: 'expense', time: { $lt: startOfMonth } }),
            getSavingsCategoryNames(req.user.id),
            // Category semantic group is a structured expected-lumpy signal (gotcha#566).
            Category.find({ user: req.user.id }).select('name group').lean(),
            // Monthly history for Seasonal Radar — is this month one the user
            // habitually overspends (their own Ramadan/Lebaran/holiday pattern)?
            Snapshot.find({ user: req.user.id }).select('yearMonth expense').lean(),
        ]);

        // Savings-group outflow (investing, moving cash to savings) is not
        // consumption — exclude it from the current set, the historical baseline
        // and the "first time in this category" signal so it never reads as
        // overspending.
        const notSavings = (t) => !savingsNames.has((t.category || '').toLowerCase());
        const currentTxns    = currentTxnsRaw.filter(notSavings);
        const historicalTxns = historicalTxnsRaw.filter(notSavings);
        const priorCategories = priorCategoriesRaw.filter(c => !savingsNames.has((c || '').toLowerCase()));

        const priorCategorySet = new Set(priorCategories.map(c => c.toLowerCase()));
        const catGroup = {};
        categories.forEach(c => { if (c.name) catGroup[c.name.toLowerCase()] = c.group; });

        // Seasonal Radar context for the current month (multiplier 1 = no change
        // outside a seasonal month). Excludes the in-progress month from the
        // learned baseline so the spike being judged can't soften its own gate.
        const season = seasonalContext(snapshots, now.year(), now.month() + 1, now.format('YYYY-MM'));

        // Per-category average + monthly totals from historical data. The monthly
        // series feeds a volatility read so a naturally-spiky category needs a
        // bigger jump before it's flagged.
        const histMap = {};
        historicalTxns.forEach(t => {
            const cat = t.category.toLowerCase();
            if (!histMap[cat]) histMap[cat] = { total: 0, count: 0, months: {} };
            histMap[cat].total += t.amount;
            histMap[cat].count++;
            const ym = moment(t.time).tz(userTz).format('YYYY-MM');
            histMap[cat].months[ym] = (histMap[cat].months[ym] || 0) + t.amount;
        });

        // Ratio a transaction must clear to flag, by how volatile its category is.
        // 'unknown' is raised 2→3: too little history should not fire at a low bar
        // (gotcha#566 — sparse lumpy categories were mis-gated as 'unknown').
        const RATIO_GATE = { fixed: 1.5, semi: 2, flexible: 4, unknown: 3 };

        const anomalies = [];
        currentTxns.forEach(t => {
            const cat = t.category.toLowerCase();
            const flags = [];

            if (!priorCategorySet.has(cat)) {
                flags.push({ type: 'first_time', message: `First time spending in ${t.category}` });
            }

            const hist = histMap[cat];
            if (hist && hist.count > 0) {
                const avg = hist.total / hist.count;
                const ratio = t.amount / avg;
                const monthTotals = Object.values(hist.months);
                const txPerMonth = monthTotals.length ? hist.count / monthTotals.length : null;
                const { volatility } = classifyVolatility(monthTotals, txPerMonth);
                let gate = RATIO_GATE[volatility] ?? 3;

                // gotcha#566: the ratio test runs on a SINGLE transaction, but the
                // gate is picked from MONTHLY-TOTAL volatility. Low-frequency lumpy
                // categories (social/gifts, one big irregular hit a month)
                // read as tame/unknown, so a normal 2–3x treat cried wolf. Two
                // structured lumpiness signals promote such a category to the
                // flexible gate — but never a genuinely flat 'fixed' category, whose
                // small jumps are the real signal:
                //   (1) semantic group is social/discretionary (expected-lumpy)
                //   (2) it posts few transactions per active month
                const grp = catGroup[cat];
                const lumpy = volatility !== 'fixed' &&
                    (grp === 'social' || grp === 'discretionary' ||
                     (txPerMonth != null && txPerMonth <= LUMPY_TX_PER_MONTH));
                if (lumpy) gate = Math.max(gate, RATIO_GATE.flexible);

                // Seasonal Radar: during a month the user habitually overspends, a
                // bigger bill is expected — widen the gate and reframe rather than alarm.
                if (season.isSeasonal) gate *= season.multiplier;

                if (ratio >= gate) {
                    const ratio1 = Math.round(ratio * 10) / 10;
                    flags.push({
                        type: 'high_amount',
                        ratio: ratio1,
                        avg: Math.round(avg),
                        ...(season.isSeasonal ? { seasonal: true } : {}),
                        message: season.isSeasonal
                            ? `${ratio1}x your normal ${t.category} spend — a lot even for ${season.label}`
                            : `This is ${ratio1}x higher than your normal ${t.category} spend`,
                    });
                }
            }

            if (flags.length > 0) {
                anomalies.push({ id: t._id, description: t.description, category: t.category, amount: t.amount, time: t.time, flags });
            }
        });

        anomalies.sort((a, b) => new Date(b.time) - new Date(a.time));

        const anomalyResponse = BaseResponseDTO.success('Anomaly detection complete', { count: anomalies.length, anomalies });
        cache.set(req.user.id, 'anomalies', cacheParams, anomalyResponse, cacheVersion);
        res.status(200).json(anomalyResponse);
    } catch (error) {
        logger.error(`Get anomalies error: ${error.message}`);
        res.status(500).json(BaseResponseDTO.error('Internal server error'));
    }
};

const ROLLING_WINDOW_DAYS = 30;

const getExplainability = async (req, res) => {
    try {
        const userTz = validTz(req.query.tz);
        const cacheParams = `${req.query.month ?? 'current'}:${userTz}`;
        const cacheVersion = cache.version(req.user.id);
        const cached = cache.get(req.user.id, 'explain', cacheParams);
        if (cached) return res.status(200).json(cached);
        const now = moment().tz(userTz);
        const monthParam = req.query.month; // optional YYYY-MM

        let periodStart, periodEnd;
        if (monthParam) {
            periodStart = moment.tz(monthParam, 'YYYY-MM', userTz).startOf('month').toDate();
            periodEnd   = moment.tz(monthParam, 'YYYY-MM', userTz).endOf('month').toDate();
        } else {
            periodStart = now.clone().startOf('month').toDate();
            periodEnd   = now.clone().endOf('month').toDate();
        }
        // moment(Date) lands in the server's zone, so month arithmetic has to be
        // pinned to the user's or a server west of them steps into the wrong month.
        const prevStart = moment(periodStart).tz(userTz).subtract(1, 'month').toDate();
        // Trailing complete months (the current, possibly-partial month is excluded)
        // used to classify each category's volatility and to supply the month-over-
        // month baseline. Six months is enough to be stable while staying recent
        // enough to reflect the user's current life.
        const historyStart = moment(periodStart).tz(userTz).subtract(6, 'month').toDate();

        const [currentTxnsRaw, historyTxnsRaw, savingsNames, changesPaused] = await Promise.all([
            Transaction.find({ user: req.user.id, type: 'expense', time: { $gte: periodStart, $lte: periodEnd } }).lean(),
            Transaction.find({ user: req.user.id, type: 'expense', time: { $gte: historyStart, $lt: periodStart } }).lean(),
            getSavingsCategoryNames(req.user.id),
            getDismissedSubjects(req.user.id, 'category-change'),
        ]);

        // Investing / moving cash to a savings-group category is a transfer, not
        // spend — exclude it so it never surfaces as a top spending category or
        // inflates the month-over-month spend baseline.
        const notSavings = (t) => !savingsNames.has((t.category || '').toLowerCase());
        const currentTxns = currentTxnsRaw.filter(notSavings);
        const historyTxns = historyTxnsRaw.filter(notSavings);

        const totalExpense = currentTxns.reduce((s, t) => s + t.amount, 0);

        const catMap = {};
        currentTxns.forEach(t => {
            if (!catMap[t.category]) catMap[t.category] = { total: 0, count: 0 };
            catMap[t.category].total += t.amount;
            catMap[t.category].count++;
        });

        // Per category, bucket the trailing window into monthly totals (in the
        // user's tz so month boundaries match their view) plus a total tx count.
        const prevYm = moment(prevStart).tz(userTz).format('YYYY-MM');
        const histByCat = {}; // cat -> { months: { ym: total }, count }
        historyTxns.forEach(t => {
            const ym = moment(t.time).tz(userTz).format('YYYY-MM');
            if (!histByCat[t.category]) histByCat[t.category] = { months: {}, count: 0 };
            histByCat[t.category].months[ym] = (histByCat[t.category].months[ym] || 0) + t.amount;
            histByCat[t.category].count++;
        });

        const currentYm = now.format('YYYY-MM');
        const isCurrent = !monthParam || monthParam === currentYm;

        // Two equal-length COMPLETE windows: pro-rating a partial month turns ordinary front-loaded spending into a four-figure percentage on day 3.
        const asOf         = now.toDate();
        const rollingStart = now.clone().subtract(ROLLING_WINDOW_DAYS, 'days').toDate();
        const priorStart   = now.clone().subtract(ROLLING_WINDOW_DAYS * 2, 'days').toDate();
        const rollingByCat = {};
        const rollingTotals = { current: 0, prior: 0 };
        [...historyTxns, ...currentTxns].forEach(t => {
            const when = new Date(t.time);
            if (when > asOf || when < priorStart) return;
            const window = when >= rollingStart ? 'current' : 'prior';
            if (!rollingByCat[t.category]) rollingByCat[t.category] = { current: 0, prior: 0 };
            rollingByCat[t.category][window] += t.amount;
            rollingTotals[window] += t.amount;
        });

        const topCategories = Object.entries(catMap)
            .sort((a, b) => b[1].total - a[1].total)
            .slice(0, 5)
            .map(([cat, v]) => {
                const hist          = histByCat[cat];
                const monthlyTotals = hist ? Object.values(hist.months) : [];
                const activeMonths  = monthlyTotals.length;
                const txPerMonth    = activeMonths > 0 ? hist.count / activeMonths : null;
                const { volatility, cv } = classifyVolatility(monthlyTotals, txPerMonth);

                const prevTotal = hist?.months[prevYm] || 0;
                const pct       = totalExpense > 0 ? Math.round((v.total / totalExpense) * 100) : 0;

                const lumpy = volatility !== 'fixed' && txPerMonth !== null && txPerMonth <= LUMPY_TX_PER_MONTH;

                // A rolling window holds 0, 1 or 2 instances of a once-a-month charge depending on the day, so committed costs stay on calendar months.
                const rolling = isCurrent && volatility !== 'fixed';
                const roll    = rollingByCat[cat] || { current: 0, prior: 0 };
                const windowKind  = rolling ? 'rolling-30d' : 'calendar-month';
                const windowTotal = rolling ? roll.current : v.total;
                const priorWindow = rolling ? roll.prior : prevTotal;

                const changePaused = changesPaused.has(cat.toLowerCase());
                const baseline = !changePaused && !lumpy && priorWindow > 0 && windowTotal > 0 ? priorWindow : null;
                const delta = baseline
                    ? Math.round(((windowTotal - baseline) / baseline) * 100)
                    : null;

                return {
                    category: cat, total: Math.round(v.total), count: v.count, pct,
                    prevTotal: Math.round(prevTotal), windowKind, windowTotal: Math.round(windowTotal),
                    baseline: baseline === null ? null : Math.round(baseline),
                    baselineMonths: activeMonths, delta, lumpy, volatility, cv,
                };
            });

        // Every current category's total bucketed by volatility class (not just topCategories).
        const volatilityBreakdown = { fixed: 0, semi: 0, flexible: 0, unknown: 0, total: 0 };
        // Category names per class so the Spending Mix bar can drill into the
        // transactions behind a segment without a second round trip.
        const volatilityCategories = { fixed: [], semi: [], flexible: [], unknown: [] };
        Object.entries(catMap).forEach(([cat, v]) => {
            const hist          = histByCat[cat];
            const monthlyTotals = hist ? Object.values(hist.months) : [];
            const activeMonths  = monthlyTotals.length;
            const txPerMonth    = activeMonths > 0 ? hist.count / activeMonths : null;
            const { volatility } = classifyVolatility(monthlyTotals, txPerMonth);
            volatilityBreakdown[volatility] += v.total;
            volatilityCategories[volatility].push(cat);
        });
        volatilityBreakdown.total = volatilityBreakdown.fixed + volatilityBreakdown.semi + volatilityBreakdown.flexible + volatilityBreakdown.unknown;
        Object.keys(volatilityBreakdown).forEach(k => { volatilityBreakdown[k] = Math.round(volatilityBreakdown[k]); });
        volatilityBreakdown.categories = volatilityCategories;

        const top3Names = topCategories.slice(0, 3).map(c => c.category).join(', ');
        const summary = topCategories.length > 0
            ? `Your spending is mainly driven by: ${top3Names}`
            : 'No spending data for this period';

        const rollingWindow = { days: ROLLING_WINDOW_DAYS, currentTotal: Math.round(rollingTotals.current), priorTotal: Math.round(rollingTotals.prior) };

        const explainResponse = BaseResponseDTO.success('Explainability analysis complete', { totalOutcome: Math.round(totalExpense), summary, topCategories, volatilityBreakdown, rolling: rollingWindow });
        cache.set(req.user.id, 'explain', cacheParams, explainResponse, cacheVersion);
        res.status(200).json(explainResponse);
    } catch (error) {
        logger.error(`Get explainability error: ${error.message}`);
        res.status(500).json(BaseResponseDTO.error('Internal server error'));
    }
};

// GET /api/transaction/recurring — detected recurring charges / subscriptions,
// their monthly cost, next-due dates, and missing-bill / price-jump alerts.
const getRecurring = async (req, res) => {
    try {
        const userTz = validTz(req.query.tz);
        const cacheParams = `${userTz}`;
        const cacheVersion = cache.version(req.user.id);
        const cached = cache.get(req.user.id, 'recurring', cacheParams);
        if (cached) return res.status(200).json(cached);

        const now = moment().tz(userTz);
        // 13 months of history: enough occurrences for weekly/monthly/quarterly
        // cadences. Yearly subscriptions need multiple years and are not detected.
        const since = now.clone().subtract(13, 'months').startOf('month').toDate();
        const txns = await Transaction.find({ user: req.user.id, type: 'expense', time: { $gte: since } })
            .select('amount category description time').lean();

        const payload = txns.map(t => ({
            id:          t._id.toString(),
            amount:      t.amount,
            category:    t.category,
            description: t.description,
            date:        moment(t.time).tz(userTz).format('YYYY-MM-DD'),
            type:        'expense',
        }));

        // Utility categories get a looser amount-stability gate (their bills vary
        // with usage). Union the seed defaults with any category the user has
        // flagged — all by exact name, never a fuzzy match on the text.
        const flagged = await Category.find({ user: req.user.id, isUtility: true }).select('name').lean();
        const utilityCategories = new Set([
            ...DEFAULT_UTILITY_CATEGORY_NAMES,
            ...flagged.map(c => c.name.toLowerCase()),
        ]);

        const result = nativeMlRecurring.detectRecurring(payload, {
            asOf: now.format('YYYY-MM-DD'),
            utilityCategories,
        });
        const response = BaseResponseDTO.success('Recurring analysis complete', result);
        cache.set(req.user.id, 'recurring', cacheParams, response, cacheVersion);
        res.status(200).json(response);
    } catch (error) {
        logger.error(`Get recurring error: ${error.message}`);
        res.status(500).json(BaseResponseDTO.error('Internal server error'));
    }
};

const getTimeToZero = async (req, res) => {
    try {
        const userTz = validTz(req.query.tz);
        const cacheParams = `${userTz}`;
        const cacheVersion = cache.version(req.user.id);
        const cached = cache.get(req.user.id, 'ttz', cacheParams);
        if (cached) return res.status(200).json(cached);

        const balance = await Balance.findOne({ user: req.user.id });
        if (!balance) {
            return res.status(404).json(BaseResponseDTO.error('User balance not found'));
        }

        const now = moment().tz(userTz);
        const thirtyDaysAgo = now.clone().subtract(30, 'days').toDate();

        const recentExpenses = await Transaction.find({ user: req.user.id, type: 'expense', time: { $gte: thirtyDaysAgo } }).lean();
        const totalSpent     = recentExpenses.reduce((s, t) => s + t.amount, 0);
        const dailyBurnRate  = totalSpent / 30;

        let daysToZero = null, projectedZeroDate = null, status = 'no_spend';

        if (dailyBurnRate > 0) {
            if (balance.amount <= 0) {
                daysToZero = 0;
                projectedZeroDate = now.toDate();
                status = 'already_zero';
            } else {
                daysToZero = Math.floor(balance.amount / dailyBurnRate);
                projectedZeroDate = now.clone().add(daysToZero, 'days').toDate();
                status = daysToZero <= 7 ? 'critical' : daysToZero <= 30 ? 'warning' : 'safe';
            }
        }

        const ttzResponse = BaseResponseDTO.success('Time to zero calculated', {
            balance: balance.amount,
            dailyBurnRate: Math.round(dailyBurnRate),
            daysToZero,
            projectedZeroDate,
            status,
        });
        cache.set(req.user.id, 'ttz', cacheParams, ttzResponse, cacheVersion);
        res.status(200).json(ttzResponse);
    } catch (error) {
        logger.error(`Get time to zero error: ${error.message}`);
        res.status(500).json(BaseResponseDTO.error('Internal server error'));
    }
};

// ── GET /api/transaction/active-months ────────────────────────────────────────
// Returns sorted list of YYYY-MM strings that have at least one transaction (via snapshots)
const getActiveMonths = async (req, res) => {
    try {
        const userId = req.user.id;
        const snapshots = await Snapshot.find({ user: userId })
            .select('yearMonth')
            .sort({ yearMonth: 1 })
            .lean();
        const months = snapshots.map(s => s.yearMonth);
        res.status(200).json(BaseResponseDTO.success('Active months retrieved', { months }));
    } catch (e) {
        logger.error(`Get active months error: ${e.message}`);
        res.status(500).json(BaseResponseDTO.error('Failed to get active months', e.message));
    }
};

const setBudget = async (req, res) => {
    try {
        const { yearMonth } = req.params;
        if (!/^\d{4}-\d{2}$/.test(yearMonth)) {
            return res.status(400).json(BaseResponseDTO.error('Invalid yearMonth — expected YYYY-MM'));
        }
        const amount = parseFloat(req.body.amount);
        if (isNaN(amount) || amount < 0) {
            return res.status(400).json(BaseResponseDTO.error('Amount must be a non-negative number'));
        }
        const rounded = Math.round(amount);

        // Always upsert the per-month record
        await Budget.findOneAndUpdate(
            { user: req.user.id, yearMonth },
            { amount: rounded },
            { upsert: true, returnDocument: 'after' }
        );

        // Only update the global default when the caller explicitly requests it
        const updateDefault = req.body.updateDefault === true || req.body.updateDefault === 'true';
        if (updateDefault) {
            await Preference.findOneAndUpdate(
                { user: req.user.id },
                { monthlyBudget: rounded },
                { upsert: true }
            );
        }

        // The cached forecast carries budget/over_budget/pct_of_budget, and its freshness check keys
        // only on the transaction count, so without this it keeps judging against the old budget.
        await MLInsight.deleteOne({ user: req.user.id, yearMonth });
        cache.invalidateUser(req.user.id);

        logger.info(`Budget set: user=${req.user.id} month=${yearMonth} amount=${rounded} updateDefault=${updateDefault}`);
        res.status(200).json(BaseResponseDTO.success('Budget set', { yearMonth, amount: rounded, updatedDefault: updateDefault }));
    } catch (e) {
        logger.error(`Set budget error: ${e.message}`);
        res.status(500).json(BaseResponseDTO.error('Failed to set budget'));
    }
};

// ── ML Insights (z-score anomaly detection + linear-regression forecast) ─────

// Shared: build payload and run the in-process analyzer. Returns raw aiData or throws.
const _runMLPipeline = async (userId, tz) => {
    const now          = moment.tz(tz);
    const yearMonth    = now.format('YYYY-MM');
    const startOfMonth = moment.tz(yearMonth + '-01', tz).startOf('day').toDate();
    const endOfMonth   = moment.tz(yearMonth + '-01', tz).endOf('month').toDate();
    const sixMonthsAgo = moment.tz(tz).subtract(6, 'months').startOf('month').toDate();

    const [transactions, budgetAmount, savingsNames, categories, snapshots] = await Promise.all([
        Transaction.find({ user: userId, type: 'expense', time: { $gte: sixMonthsAgo, $lte: endOfMonth } }).lean(),
        resolveMonthlyBudget(userId, yearMonth),
        getSavingsCategoryNames(userId),
        // Category group feeds the ML anomaly detector's lumpiness gate (gotcha#566).
        Category.find({ user: userId }).select('name group isUtility').lean(),
        // Monthly history for Seasonal Radar suppression.
        Snapshot.find({ user: userId }).select('yearMonth expense').lean(),
    ]);

    const catGroup = {};
    categories.forEach(c => { if (c.name) catGroup[c.name] = c.group; });

    // The same seed-plus-flagged union getRecurring builds, so the forecast and
    // the recurring card agree on which bills vary with usage.
    const utilityCategories = new Set([
        ...DEFAULT_UTILITY_CATEGORY_NAMES,
        ...categories.filter(c => c.isUtility && c.name).map(c => c.name.toLowerCase()),
    ]);

    const isSavings = (tx) => savingsNames.has((tx.category || '').toLowerCase());

    // Current-month tx count (used for cache staleness check). Counts ALL
    // current-month expenses — it must stay in step with the countDocuments the
    // ML-insights endpoints use as the cache key, so it is not savings-filtered.
    const currentMonthTxCount = transactions.filter(tx => tx.time >= startOfMonth).length;

    // Daily totals for the spend forecast — savings-group outflow is a transfer,
    // not spend, so it is excluded from the projection.
    const dailyMap = {};
    for (const tx of transactions) {
        if (tx.time >= startOfMonth && !isSavings(tx)) {
            const day = moment.tz(tx.time, tz).date();
            dailyMap[day] = (dailyMap[day] || 0) + tx.amount;
        }
    }

    const txPayload = transactions.map(tx => ({
        id:               tx._id.toString(),
        amount:           tx.amount,
        category:         tx.category,
        group:            catGroup[tx.category], // expected-lumpy signal for gotcha#566
        date:             moment.tz(tx.time, tz).format('YYYY-MM-DD'),
        description:      tx.description,
        type:             tx.type,
        is_current_month: tx.time >= startOfMonth,
        // Skipped by the anomaly detector — investing isn't overspending.
        is_savings:       isSavings(tx),
    }));

    // Seasonal Radar: widen the anomaly bar during a month the user habitually
    // overspends. Excludes the in-progress month from its own learned baseline.
    const season = seasonalContext(snapshots, now.year(), now.month() + 1, yearMonth);

    const analyzePayload = {
        transactions:  txPayload,
        daily_totals:  Object.entries(dailyMap).map(([day, amount]) => ({ day: parseInt(day, 10), amount })),
        current_day:   now.date(),
        days_in_month: now.daysInMonth(),
        budget:        budgetAmount > 0 ? budgetAmount : null,
        seasonal:      { active: season.isSeasonal, multiplier: season.multiplier },
        as_of:         now.format('YYYY-MM-DD'),
        utility_categories: utilityCategories,
    };

    const aiData = nativeMl.analyze(analyzePayload);
    return { aiData, yearMonth, currentMonthTxCount };
};

// Shared: return cached MLInsight doc as a response payload
const _serveCache = (cached, stale = false) => ({
    anomalies:    cached.anomalies,
    anomalyCount: cached.anomalyCount,
    forecast:     cached.forecast,
    generatedAt:  cached.generatedAt,
    fromCache:    true,
    stale,
});

const getMLInsights = async (req, res) => {
    const userId = req.user.id;
    const tz     = validTz(req.query.tz);

    try {
        const now       = moment.tz(tz);
        const yearMonth = now.format('YYYY-MM');

        const [cached, currentCount] = await Promise.all([
            MLInsight.findOne({ user: userId, yearMonth }).lean(),
            Transaction.countDocuments({
                user: userId,
                type: 'expense',
                time: {
                    $gte: moment.tz(yearMonth + '-01', tz).startOf('day').toDate(),
                    $lte: moment.tz(yearMonth + '-01', tz).endOf('month').toDate(),
                },
            }),
        ]);

        // Cache hit — txCount unchanged, serve immediately
        if (cached && currentCount === cached.txCountSnapshot) {
            return res.status(200).json(BaseResponseDTO.success('ML insights (cached)', _serveCache(cached, false)));
        }

        // Cache stale or missing — regenerate in-process
        try {
            const { aiData, currentMonthTxCount } = await _runMLPipeline(userId, tz);

            await MLInsight.findOneAndUpdate(
                { user: userId, yearMonth },
                {
                    generatedAt:     new Date(),
                    txCountSnapshot: currentMonthTxCount,
                    anomalies:       aiData.anomalies    ?? [],
                    anomalyCount:    aiData.anomaly_count ?? 0,
                    forecast:        aiData.forecast     ?? null,
                },
                { upsert: true, returnDocument: 'after' },
            );

            return res.status(200).json(BaseResponseDTO.success('ML insights', {
                ...aiData,
                generatedAt: new Date(),
                fromCache:   false,
                stale:       false,
            }));
        } catch (aiErr) {
            logger.error(`ML insights analyzer error: ${aiErr.message}`);
            // Analyzer failed — serve stale cache if available rather than showing an error
            if (cached) {
                return res.status(200).json(BaseResponseDTO.success('ML insights (stale)', _serveCache(cached, true)));
            }
            // No cache at all — return empty shell so UI doesn't break
            return res.status(200).json(BaseResponseDTO.success('ML insights (unavailable)', {
                anomalies: [], anomalyCount: 0,
                forecast:  { available: false },
                fromCache: false, stale: false, unavailable: true,
            }));
        }
    } catch (e) {
        logger.error(`ML insights error: ${e.message}`);
        return res.status(500).json(BaseResponseDTO.error('Failed to load ML insights'));
    }
};

// Refresh: serve cache if still fresh; rerun analyzer only when txCount changed or ?force=true
const refreshMLInsights = async (req, res) => {
    const userId = req.user.id;
    const tz     = validTz(req.query.tz);

    try {
        const now       = moment.tz(tz);
        const yearMonth = now.format('YYYY-MM');

        // Asking to refresh is the signal. The transaction count cannot tell us the
        // analyzer itself changed, so a cache written by older code looked current.
        const cached = await MLInsight.findOne({ user: userId, yearMonth }).lean();

        try {
            const { aiData, currentMonthTxCount } = await _runMLPipeline(userId, tz);

            await MLInsight.findOneAndUpdate(
                { user: userId, yearMonth },
                {
                    generatedAt:     new Date(),
                    txCountSnapshot: currentMonthTxCount,
                    anomalies:       aiData.anomalies    ?? [],
                    anomalyCount:    aiData.anomaly_count ?? 0,
                    forecast:        aiData.forecast     ?? null,
                },
                { upsert: true, returnDocument: 'after' },
            );

            return res.status(200).json(BaseResponseDTO.success('ML insights refreshed', {
                ...aiData,
                generatedAt: new Date(),
                fromCache:   false,
                stale:       false,
            }));
        } catch (aiErr) {
            logger.error(`Refresh ML insights AI error: ${aiErr.message}`);
            // Fall back to stale cache rather than returning an error
            if (cached) {
                return res.status(200).json(BaseResponseDTO.success('ML insights (stale — AI unavailable)', _serveCache(cached, true)));
            }
            return res.status(200).json(BaseResponseDTO.success('ML insights (unavailable)', {
                anomalies: [], anomalyCount: 0,
                forecast:  { available: false },
                fromCache: false, stale: false, unavailable: true,
            }));
        }
    } catch (e) {
        logger.error(`Refresh ML insights error: ${e.message}`);
        return res.status(500).json(BaseResponseDTO.error('Failed to refresh ML insights'));
    }
};

// ── GET /api/transaction/recap ────────────────────────────────────────────────
// Money Recap: a rule-based, fully in-process monthly "wrapped". Stitches a
// plain-language narrative + stat tiles out of signals already computed — the
// monthly Snapshot (this month vs prior), Financial Health, streak, net-worth
// delta, ML anomaly count and top category mover. No LLM, nothing leaves the box.
const getRecap = async (req, res) => {
    try {
        const userId = req.user.id;
        const userTz = validTz(req.query.tz);
        const now    = moment.tz(userTz);

        // Target month: ?month=YYYY-MM, defaulting to the most recent COMPLETE
        // month (a recap summarises a finished month).
        const monthParam = typeof req.query.month === 'string' ? req.query.month : null;
        if (monthParam && !/^\d{4}-(0[1-9]|1[0-2])$/.test(monthParam)) {
            return res.status(400).json(BaseResponseDTO.error('Invalid month — expected YYYY-MM'));
        }
        const targetYm   = monthParam || now.clone().subtract(1, 'month').format('YYYY-MM');
        const priorYm    = moment.tz(targetYm + '-01', 'YYYY-MM-DD', userTz).subtract(1, 'month').format('YYYY-MM');
        const monthLabel = moment.tz(targetYm + '-01', 'YYYY-MM-DD', userTz).format('MMMM YYYY');

        const cacheParams = `${targetYm}:${userTz}`;
        const cacheVersion = cache.version(userId);
        const cached = cache.get(userId, 'recap', cacheParams);
        if (cached) return res.status(200).json(cached);

        const [curSnap, priorSnap, nwCur, nwPrior, user, mlDoc, savingsNames] = await Promise.all([
            Snapshot.findOne({ user: userId, yearMonth: targetYm }).lean(),
            Snapshot.findOne({ user: userId, yearMonth: priorYm }).lean(),
            NetWorthSnapshot.findOne({ user: userId, yearMonth: targetYm }).select('netWorth').lean(),
            NetWorthSnapshot.findOne({ user: userId, yearMonth: priorYm }).select('netWorth').lean(),
            User.findById(userId).select('streakDays longestStreak').lean(),
            MLInsight.findOne({ user: userId, yearMonth: targetYm }).select('anomalyCount').lean(),
            getSavingsCategoryNames(userId),
        ]);

        // Financial Health is a current-standing score, reused from gamification.
        // Non-fatal — a failure just drops that one tile.
        let health = null;
        try { health = await computeHealth(userId, userTz); } catch (e) {
            logger.warn(`Recap health compute failed for ${userId}: ${e.message}`);
        }

        // Savings-group outflow is retained, not spent, so it comes out of both the
        // spend total and the category rows. Subtracting the savings rows rather than
        // re-summing the rest keeps the total right on a snapshot with no byCategory.
        const isSavingsRow = (c) => savingsNames.has((c.category || '').toLowerCase());
        const toSnapInput = (s) => {
            if (!s) return null;
            const rows = s.byCategory || [];
            const savingsTotal = rows.filter(isSavingsRow).reduce((sum, c) => sum + (c.total || 0), 0);
            return {
                income:  s.income || 0,
                expense: Math.max((s.expense || 0) - savingsTotal, 0),
                txCount: s.txCount || 0,
                byCategory: rows.filter(c => !isSavingsRow(c))
                    .map(c => ({ category: c.category, total: c.total, count: c.count })),
            };
        };

        const recap = buildRecap({
            month:      targetYm,
            monthLabel,
            current:    toSnapInput(curSnap),
            prior:      toSnapInput(priorSnap),
            netWorth:   { current: nwCur ? nwCur.netWorth : null, prior: nwPrior ? nwPrior.netWorth : null },
            streak:     { current: user?.streakDays || 0, longest: user?.longestStreak || 0 },
            health:     health && health.score != null ? { score: health.score } : null,
            anomalyCount: mlDoc ? (mlDoc.anomalyCount ?? null) : null,
        });

        const response = BaseResponseDTO.success('Money recap', recap);
        cache.set(userId, 'recap', cacheParams, response, cacheVersion);
        res.status(200).json(response);
    } catch (error) {
        logger.error(`Get recap error: ${error.message}`);
        res.status(500).json(BaseResponseDTO.error('Internal server error'));
    }
};

// ── GET /api/transaction/recap/year ───────────────────────────────────────────
// Reads Snapshots and net-worth readings. The running month is left out, because a
// part-month in a yearly total reads as a collapse in spend.
const NET_WORTH_MAX_AGE_MONTHS = 2;

const shiftMonth = (yearMonth, by) => moment.utc(`${yearMonth}-01`).add(by, 'month').format('YYYY-MM');

// Older snapshots can hold an expense total with missing category rows, which would hide
// savings inside spending. The slack covers per-category rounding.
const lacksCategoryRows = ({ expense = 0, byCategory = [] }) =>
    expense - byCategory.reduce((sum, c) => sum + (c.total || 0), 0) > byCategory.length + 1;

// Days with an entry, tagged project costs and goals. Goals are a reading of today, so only the current recap carries them.
const readStoryExtras = async ({ userId, year, lastYm, userTz, savingsNames, withGoals }) => {
    const from = moment.tz(`${year}-01-01`, 'YYYY-MM-DD', userTz).toDate();
    const endYm = lastYm < `${year}-12` ? lastYm : `${year}-12`;
    const to   = moment.tz(`${endYm}-01`, 'YYYY-MM-DD', userTz).add(1, 'month').toDate();
    const user = new mongoose.Types.ObjectId(String(userId));
    const yearEnd = moment.tz(`${year + 1}-01-01`, 'YYYY-MM-DD', userTz).toDate();
    // Savings outflow is already told as invested, so it is not told again as a project cost.
    const spentInSpan = { $and: [
        { $gte: ['$time', from] }, { $lt: ['$time', to] },
        { $not: [{ $in: [{ $toLower: '$category' }, [...savingsNames]] }] },
    ] };

    const [days, projects, goals] = await Promise.all([
        Transaction.aggregate([
            { $match: { user, time: { $gte: from, $lt: to } } },
            { $group: { _id: { $dateToString: { date: '$time', format: '%Y-%m-%d', timezone: userTz } } } },
        ]),
        Project.find({ user: userId }).select('name budget').lean(),
        withGoals ? Goal.find({ user: userId, createdAt: { $lt: yearEnd } }).select('description achieve price savedAmount createdAt').lean() : [],
    ]);

    const costs = projects.length ? await Transaction.aggregate([
        { $match: { user, project: { $in: projects.map((p) => p._id) }, type: 'expense' } },
        { $group: {
            _id: '$project',
            total: { $sum: '$amount' },
            spent: { $sum: { $cond: [spentInSpan, '$amount', 0] } },
            count: { $sum: { $cond: [spentInSpan, 1, 0] } },
        } },
    ]) : [];
    const costOf = new Map(costs.map((c) => [String(c._id), c]));

    return {
        loggedDays: days.map((d) => d._id),
        projects: projects.flatMap((p) => {
            const cost = costOf.get(String(p._id));
            if (!cost) return [];
            const whole = Math.abs(cost.total - cost.spent) < 0.005;
            return [{ name: p.name, spent: cost.spent, count: cost.count, budget: p.budget > 0 && whole ? p.budget : null }];
        }),
        // Nothing records when a goal was reached, so only one also started this year is known to belong here.
        goals: goals
            .map((g) => ({ g, reached: g.achieve === 1 || g.savedAmount >= g.price }))
            .filter(({ g, reached }) => !reached || g.createdAt >= from)
            .map(({ g, reached }) => ({ name: g.description, saved: g.savedAmount || 0, target: g.price, reached })),
    };
};

const getYearRecap = async (req, res) => {
    try {
        const userId = req.user.id;
        const userTz = validTz(req.query.tz);
        const now    = moment.tz(userTz);

        const yearParam = typeof req.query.year === 'string' ? req.query.year : null;
        if (yearParam && !/^\d{4}$/.test(yearParam)) {
            return res.status(400).json(BaseResponseDTO.error('Invalid year, expected YYYY'));
        }

        // Until a new year has enough complete months, the default is the one that just ended.
        const lastComplete = now.clone().subtract(1, 'month');
        const defaultYear  = lastComplete.month() + 1 < MIN_MONTHS ? lastComplete.year() - 1 : lastComplete.year();
        const year         = yearParam ? Number(yearParam) : defaultYear;
        const lastYm       = lastComplete.format('YYYY-MM');

        const cacheParams = `${year}:${lastYm}:${userTz}`;
        const cacheVersion = cache.version(userId);
        const cached = cache.get(userId, 'recapYear', cacheParams);
        if (cached) return res.status(200).json(cached);

        // Deleting a month's last row leaves a zeroed snapshot, which is not a month the user logged.
        const readSnaps = () => Snapshot.find({
            user: userId,
            yearMonth: { $gte: `${year - 1}-01`, $lte: `${year}-12` },
            txCount: { $gt: 0 },
        }).select('yearMonth income expense txCount byCategory').lean();

        let [snaps, savingsNames] = await Promise.all([readSnaps(), getSavingsCategoryNames(userId)]);
        const incomplete = snaps.filter(lacksCategoryRows);
        if (incomplete.length) {
            for (const s of incomplete) await refreshSnapshot(userId, s.yearMonth, userTz);
            snaps = await readSnaps();
        }

        // Savings-group outflow is retained, not spent, exactly as the monthly recap treats it.
        const isSavingsRow = (c) => savingsNames.has((c.category || '').toLowerCase());
        const toMonth = (s) => {
            const rows = s.byCategory || [];
            const savingsTotal = rows.filter(isSavingsRow).reduce((sum, c) => sum + (c.total || 0), 0);
            return {
                yearMonth: s.yearMonth,
                income:  s.income || 0,
                expense: Math.max((s.expense || 0) - savingsTotal, 0),
                txCount: s.txCount || 0,
                byCategory: rows.filter((c) => !isSavingsRow(c))
                    .map((c) => ({ category: c.category, total: c.total, count: c.count })),
            };
        };
        const inYear = (y) => snaps
            .filter((s) => s.yearMonth.startsWith(`${y}-`) && s.yearMonth <= lastYm)
            .map(toMonth)
            .sort((a, b) => a.yearMonth.localeCompare(b.yearMonth));
        const months = inYear(year);

        // Readings exist only for months the user saved holdings, so each end of the span
        // takes the nearest earlier one, up to NET_WORTH_MAX_AGE_MONTHS back.
        const netWorth = { start: null, end: null };
        if (months.length) {
            const opening = shiftMonth(months[0].yearMonth, -1);
            const closing = months[months.length - 1].yearMonth;
            const readings = await NetWorthSnapshot.find({
                user: userId,
                yearMonth: { $gte: shiftMonth(opening, -NET_WORTH_MAX_AGE_MONTHS), $lte: closing },
            }).select('yearMonth netWorth').sort({ yearMonth: -1 }).lean();
            const start = readings.find((r) => r.yearMonth <= opening);
            const end   = readings.find((r) => r.yearMonth > opening
                && r.yearMonth >= shiftMonth(closing, -NET_WORTH_MAX_AGE_MONTHS));
            netWorth.start = start ? start.netWorth : null;
            netWorth.end   = end ? end.netWorth : null;
        }

        const invested = rollUpCategories(snaps
            .filter((s) => s.yearMonth.startsWith(`${year}-`) && s.yearMonth <= lastYm)
            .map((s) => ({ ...s, byCategory: (s.byCategory || []).filter(isSavingsRow) })));
        const extras = months.length < MIN_MONTHS ? {}
            : await readStoryExtras({ userId, year, lastYm, userTz, savingsNames, withGoals: year === defaultYear });

        const recap = buildYearRecap({
            ...extras,
            invested,
            year,
            inProgress: year === now.year(),
            months,
            priorMonths: inYear(year - 1),
            netWorth,
        });

        // Covers every figure shown, so a client holding a rendered copy can tell it is out of date.
        recap.fingerprint = crypto.createHash('sha256').update(JSON.stringify(recap)).digest('hex').slice(0, 16);

        const response = BaseResponseDTO.success('Year in review', recap);
        cache.set(userId, 'recapYear', cacheParams, response, cacheVersion);
        res.status(200).json(response);
    } catch (error) {
        logger.error(`Get year recap error: ${error.message}`);
        res.status(500).json(BaseResponseDTO.error('Internal server error'));
    }
};

// ── GET /api/transaction/year-over-year ───────────────────────────────────────
// The same calendar month a year earlier, which is the only baseline that holds
// still while a habit moves with the season. Reads two Snapshots and nothing
// else. Both windows are whole months: pacing a partial month against a finished
// one reads as a collapse in spending for the first three weeks of every month.
const getYearOverYear = async (req, res) => {
    try {
        const userId = req.user.id;
        const userTz = validTz(req.query.tz);
        const now    = moment.tz(userTz);

        const monthParam = typeof req.query.month === 'string' ? req.query.month : null;
        if (monthParam && !/^\d{4}-(0[1-9]|1[0-2])$/.test(monthParam)) {
            return res.status(400).json(BaseResponseDTO.error('Invalid month — expected YYYY-MM'));
        }
        const targetYm   = monthParam || now.clone().subtract(1, 'month').format('YYYY-MM');
        const baseYm     = moment.tz(targetYm + '-01', 'YYYY-MM-DD', userTz).subtract(1, 'year').format('YYYY-MM');
        const monthLabel = moment.tz(targetYm + '-01', 'YYYY-MM-DD', userTz).format('MMMM YYYY');
        const baseLabel  = moment.tz(baseYm + '-01', 'YYYY-MM-DD', userTz).format('MMMM YYYY');

        const cacheParams = `${targetYm}:${userTz}`;
        const cacheVersion = cache.version(userId);
        const cached = cache.get(userId, 'yoy', cacheParams);
        if (cached) return res.status(200).json(cached);

        const [curSnap, baseSnap, savingsNames] = await Promise.all([
            Snapshot.findOne({ user: userId, yearMonth: targetYm }).lean(),
            Snapshot.findOne({ user: userId, yearMonth: baseYm }).lean(),
            getSavingsCategoryNames(userId),
        ]);

        // One of the two windows has no reading, so there is no comparison to make.
        // Reported as unavailable rather than as a 100% fall against a zero.
        if (!curSnap || !baseSnap) {
            const payload = BaseResponseDTO.success('No year-over-year baseline yet', {
                available: false,
                yearMonth: targetYm,
                baselineYearMonth: baseYm,
                monthLabel,
                baselineLabel: baseLabel,
            });
            cache.set(userId, 'yoy', cacheParams, payload, cacheVersion);
            return res.status(200).json(payload);
        }

        // byCategory is an exact decomposition of expense, so savings-group outflow
        // comes out of it here instead of re-reading the ledger.
        const nonSavingsRows = (snap) => (snap.byCategory || []).filter((c) => !savingsNames.has((c.category || '').toLowerCase()));
        const spendOf = (snap) => Math.round(nonSavingsRows(snap).reduce((s, c) => s + (c.total || 0), 0));

        const spend     = spendOf(curSnap);
        const baseSpend = spendOf(baseSnap);
        const income     = Math.round(curSnap.income || 0);
        const baseIncome = Math.round(baseSnap.income || 0);

        // The floor is a share of the spend being judged, so it travels with the
        // user's currency instead of being a fixed figure in one of them.
        const floor = materialityFloor(spend, baseSpend);

        const byCategory = new Map();
        const put = (category, key, value) => {
            const row = byCategory.get(category) || { category, total: 0, baselineTotal: 0 };
            row[key] = Math.round(value || 0);
            byCategory.set(category, row);
        };
        for (const c of nonSavingsRows(curSnap))  put(c.category, 'total', c.total);
        for (const c of nonSavingsRows(baseSnap)) put(c.category, 'baselineTotal', c.total);

        const movers = [...byCategory.values()]
            .map((r) => ({ ...r, delta: r.total - r.baselineTotal }))
            .filter((r) => Math.abs(r.delta) >= floor)
            .sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))
            .slice(0, 5);

        const response = BaseResponseDTO.success('Year-over-year comparison', {
            available: true,
            yearMonth: targetYm,
            baselineYearMonth: baseYm,
            monthLabel,
            baselineLabel: baseLabel,
            spend,
            baselineSpend: baseSpend,
            spendDelta: spend - baseSpend,
            income,
            baselineIncome: baseIncome,
            incomeDelta: income - baseIncome,
            materialityFloor: Math.round(floor),
            movers,
        });

        cache.set(userId, 'yoy', cacheParams, response, cacheVersion);
        res.status(200).json(response);
    } catch (error) {
        logger.error(`Get year-over-year error: ${error.message}`);
        res.status(500).json(BaseResponseDTO.error('Internal server error'));
    }
};

// ── GET /api/transaction/runway ───────────────────────────────────────────────
// Payday Runway: forward "safe to spend before your next income". Infers income
// cadence from income history, projects the balance to the next expected payday
// using upcoming recurring bills (services/ml/recurring) + a discretionary run-
// rate, and reports a safe-to-spend figure and the day the balance would go
// negative. Degrades to a rolling-30-day runway when income cadence is unclear.
const getRunway = async (req, res) => {
    try {
        const userId = req.user.id;
        const userTz = validTz(req.query.tz);
        const cacheParams = `${userTz}`;
        const cacheVersion = cache.version(userId);
        const cached = cache.get(userId, 'runway', cacheParams);
        if (cached) return res.status(200).json(cached);

        const now  = moment().tz(userTz);
        const asOf = now.format('YYYY-MM-DD');

        const balanceDoc = await Balance.findOne({ user: userId }).select('amount').lean();
        if (!balanceDoc) {
            return res.status(404).json(BaseResponseDTO.error('User balance not found'));
        }

        const incomeSince    = now.clone().subtract(9, 'months').startOf('month').toDate();
        const recurringSince = now.clone().subtract(13, 'months').startOf('month').toDate();
        const thirtyAgo      = now.clone().subtract(30, 'days').toDate();

        const [incomeTxns, expenseTxns, recentExpenses, flagged] = await Promise.all([
            Transaction.find({ user: userId, type: 'income', time: { $gte: incomeSince } }).select('amount time').lean(),
            Transaction.find({ user: userId, type: 'expense', time: { $gte: recurringSince } }).select('amount category description time').lean(),
            Transaction.find({ user: userId, type: 'expense', time: { $gte: thirtyAgo } }).select('amount').lean(),
            Category.find({ user: userId, isUtility: true }).select('name').lean(),
        ]);

        const incomeEvents = incomeTxns.map(t => ({
            date:   moment(t.time).tz(userTz).format('YYYY-MM-DD'),
            amount: t.amount,
        }));

        const recurringPayload = expenseTxns.map(t => ({
            id:          t._id.toString(),
            amount:      t.amount,
            category:    t.category,
            description: t.description,
            date:        moment(t.time).tz(userTz).format('YYYY-MM-DD'),
            type:        'expense',
        }));
        const utilityCategories = new Set([
            ...DEFAULT_UTILITY_CATEGORY_NAMES,
            ...flagged.map(c => c.name.toLowerCase()),
        ]);
        const recurringResult = nativeMlRecurring.detectRecurring(recurringPayload, { asOf, utilityCategories });

        // Upcoming recurring bills become scheduled outflows in the projection.
        const bills = recurringResult.recurring
            .filter(r => r.nextDue)
            .map(r => ({ merchant: r.merchant, dueDate: r.nextDue, amount: r.typicalAmount, intervalDays: r.intervalDays }));

        // Discretionary run-rate: last-30-day expense minus the recurring monthly
        // share, so bills aren't double-counted against the everyday burn.
        const last30Expense   = recentExpenses.reduce((s, t) => s + t.amount, 0);
        const recurringDaily  = (recurringResult.monthlyTotal || 0) / 30.44;
        const discretionaryDaily = Math.max(0, last30Expense / 30 - recurringDaily);

        const runway = computeRunway({
            asOf,
            balance: balanceDoc.amount,
            incomeEvents,
            bills,
            discretionaryDaily,
            priceChanges: recurringResult.alerts.filter(a => a.type === 'price_up'),
            recurringMonthlyTotal: recurringResult.monthlyTotal,
        });

        const response = BaseResponseDTO.success('Payday runway calculated', runway);
        cache.set(userId, 'runway', cacheParams, response, cacheVersion);
        res.status(200).json(response);
    } catch (error) {
        logger.error(`Get runway error: ${error.message}`);
        res.status(500).json(BaseResponseDTO.error('Internal server error'));
    }
};

module.exports = {
    getAnalytics,
    getMerchants,
    getAnomalies,
    getExplainability,
    getRecurring,
    getTimeToZero,
    getActiveMonths,
    setBudget,
    getMLInsights,
    refreshMLInsights,
    getRecap,
    getYearRecap,
    getYearOverYear,
    getRunway,
};
