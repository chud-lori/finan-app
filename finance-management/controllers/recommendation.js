const moment = require('moment-timezone');
const Transaction = require('../models/transaction.model');
const Goal = require('../models/goal.model');
const Balance = require('../models/balance.model');
const MLInsight = require('../models/mlinsight.model');
const Snapshot = require('../models/snapshot.model');
const Allocation = require('../models/allocation.model');
const NetWorth = require('../models/netWorth.model');
const Preference = require('../models/preference.model');
const { lookAhead } = require('../helpers/seasonalRadar');
const { detectWindfall } = require('../helpers/windfall');
const { materialityFloor, isMaterial } = require('../helpers/materiality');
const { getSavingsCategoryNames } = require('../helpers/savingsCategories');

const validTz = require('../helpers/validTz');
const { toCents } = require('../helpers/toCents');
const { fail } = require('../helpers/requestErrors');

const getSmartRecommendations = async (req, res) => {
    const userId = req.user.id;
    const tz     = validTz(req.query.tz);

    try {
        const now           = moment.tz(tz);
        const monthStart    = now.clone().startOf('month').toDate();
        const monthEnd      = now.clone().endOf('month').toDate();
        const threeMonthsAgo = now.clone().subtract(3, 'months').startOf('month').toDate();
        const weekAgo       = now.clone().subtract(7, 'days').toDate();

        const [thisMonthTxns, last3MonthsTxns, recentTxn, goals, balance, mlCache, snapshots, netWorthDoc, savingsNames, preference] = await Promise.all([
            Transaction.find({ user: userId, time: { $gte: monthStart, $lte: monthEnd } })
                .select('amount type category').lean(),
            Transaction.find({ user: userId, time: { $gte: threeMonthsAgo, $lt: monthStart } })
                .select('amount type category').lean(),
            Transaction.findOne({ user: userId }).sort({ time: -1 }).select('time').lean(),
            // Must include achieved goals, or completing the emergency fund resurrects the nudge.
            Goal.find({ user: userId }).select('description achieve kind').lean(),
            Balance.findOne({ user: userId }).select('amount').lean(),
            MLInsight.findOne({ user: userId, yearMonth: now.format('YYYY-MM') }).select('anomalyCount').lean(),
            Snapshot.find({ user: userId }).select('yearMonth expense byCategory').lean(),
            NetWorth.findOne({ user: userId }).select('assets').lean(),
            getSavingsCategoryNames(userId),
            Preference.findOne({ user: userId }).select('seasonalTips').lean(),
        ]);

        const recs = [];

        if (recentTxn && new Date(recentTxn.time) < weekAgo) {
            recs.push({
                id:   'no_activity',
                type: 'tip',
                icon: '📝',
                title: 'Welcome back',
                body:  'Add something from today and carry on from here. You can fill in earlier days later, or leave them blank.',
                cta:  { label: 'Add transaction', href: '/add' },
            });
        }

        const income  = thisMonthTxns.filter(t => t.type === 'income').reduce((s, t) => s + t.amount, 0);
        const isSpending = t => t.type === 'expense' && !savingsNames.has((t.category || '').toLowerCase());
        const expense = thisMonthTxns.filter(isSpending).reduce((s, t) => s + t.amount, 0);
        const savingsRate = income > 0 ? ((income - expense) / income) * 100 : null;

        const totalExpense3     = last3MonthsTxns.filter(isSpending).reduce((s, t) => s + t.amount, 0);
        const avgMonthlyExpense = totalExpense3 / 3;
        const floor             = materialityFloor(expense, avgMonthlyExpense);

        if (savingsRate !== null && savingsRate >= 25) {
            recs.push({
                id:   'savings_rate_good',
                type: 'success',
                icon: '🎯',
                title: `${Math.round(savingsRate)}% savings rate this month`,
                body:  `You're saving ${Math.round(savingsRate)}% of your income — above the recommended 20%. See when you can reach financial independence.`,
                cta:  { label: 'Try FIRE Calculator', href: '/recommendation?tool=fire' },
            });
        } else if (savingsRate !== null && income > 0 && expense > income && isMaterial(expense - income, floor)) {
            recs.push({
                id:   'overspending_month',
                type: 'warning',
                icon: '⚠️',
                title: 'Spending exceeds income this month',
                body:  'You\'ve spent more than you earned this month. The 50/30/20 rule can help you realign your spending.',
                figures: { from: toCents(income), to: toCents(expense), fromLabel: 'earned', toLabel: 'spent' },
                cta:  { label: 'Check 50/30/20 Budget', href: '/recommendation?tool=rule' },
            });
        }

        const catAvg   = {};
        const catThis  = {};
        const catCount = {};
        for (const t of last3MonthsTxns) {
            if (!isSpending(t)) continue;
            catAvg[t.category] = (catAvg[t.category] || 0) + t.amount;
        }
        for (const cat in catAvg) catAvg[cat] /= 3;
        for (const t of thisMonthTxns) {
            if (!isSpending(t)) continue;
            catThis[t.category]  = (catThis[t.category] || 0) + t.amount;
            catCount[t.category] = (catCount[t.category] || 0) + 1;
        }

        let topCat = null, topExcess = 0;
        for (const cat in catThis) {
            const avg = catAvg[cat];
            if (!avg || avg < 1) continue;
            const excess = catThis[cat] - avg;
            if (catThis[cat] / avg <= 1.3) continue;
            if (!isMaterial(excess, floor)) continue;
            if (excess <= topExcess) continue;
            topExcess = excess; topCat = cat;
        }
        if (topCat) {
            const restsOnOnePurchase = catCount[topCat] === 1;
            recs.push({
                id:   `overspend_${topCat}`,
                type: restsOnOnePurchase ? 'info' : 'warning',
                icon: '📊',
                title: restsOnOnePurchase
                    ? `One ${topCat} purchase put ${topCat} above its usual`
                    : `${topCat} is running above your usual`,
                body:  restsOnOnePurchase
                    ? `That single purchase is above your 3-month average for ${topCat}. It looks like a one-off, not a new habit.`
                    : `You've spent more on ${topCat} than your 3-month average. Small cuts here add up quickly.`,
                figures: { from: toCents(catAvg[topCat]), to: toCents(catThis[topCat]), fromLabel: '3-month average', toLabel: 'this month', count: catCount[topCat] },
                cta:  { label: 'View Analytics', href: '/analytics' },
            });
        }

        // Suppressed only by structured state (emergency_fund asset row or kind='emergency' goal) — never match on name here.
        const hasEmergencyGoal = (netWorthDoc?.assets || []).some(a => a.type === 'emergency_fund')
            || goals.some(g => g.kind === 'emergency');
        if (!hasEmergencyGoal) {
            const balanceAmt      = balance?.amount ?? 0;
            const monthsCovered   = avgMonthlyExpense > 0 ? balanceAmt / avgMonthlyExpense : null;
            if (monthsCovered !== null && monthsCovered < 3) {
                recs.push({
                    id:   'emergency_fund',
                    type: 'tip',
                    icon: '🛡️',
                    title: 'Emergency fund under 3 months',
                    body:  `Your balance covers ~${monthsCovered.toFixed(1)} months of expenses. Experts recommend 3–6 months as a safety net.`,
                    // Amounts travel in `prefill`: in the link they would reach browser history and server logs.
                    cta:  {
                        label: 'Plan & save this goal',
                        href: '/recommendation?tool=emergency',
                        prefill: { monthly: Math.round(avgMonthlyExpense), saved: Math.max(Math.round(balanceAmt), 0) },
                    },
                });
            }
        }

        if (mlCache?.anomalyCount > 0) {
            recs.push({
                id:   'ml_anomaly',
                type: 'info',
                icon: '🔍',
                title: `${mlCache.anomalyCount} unusual transaction${mlCache.anomalyCount > 1 ? 's' : ''} detected`,
                body:  'AI analysis flagged some spending patterns that look out of the ordinary. Review your Insights for details.',
                cta:  { label: 'View AI Insights', href: '/insights' },
            });
        }

        const hasSeasonalGoal = goals.some(g => /ramadan|lebaran|thr|hari raya|seasonal|holiday|festive/i.test(g.description || ''));
        if (!hasSeasonalGoal) {
            const spending = snapshots.map(s => ({
                yearMonth: s.yearMonth,
                expense: (s.byCategory || [])
                    .filter(c => savingsNames.has((c.category || '').toLowerCase()))
                    .reduce((left, c) => left - (c.total || 0), s.expense || 0),
            }));
            const ahead = lookAhead(spending, { year: now.year(), month: now.month() + 1 }, 2,
                { calendar: preference?.seasonalTips === true });
            // The CTA saves a goal under this name, which clears the nudge for that month of that year only.
            const goalName = ahead && `${ahead.monthName} ${now.clone().add(ahead.monthsAway, 'months').year()} set-aside`;
            if (ahead && !goals.some(g => g.description === goalName)) {
                const prefill = { name: goalName };
                let body = `Ramadan and Lebaran fall around ${ahead.monthName}. If you spend more then, setting a little aside now would help.`;
                let figures = null;
                if (ahead.suggestedSetAside != null) {
                    prefill.target = Math.round(ahead.suggestedSetAside);
                    body = `You spent more than usual in ${ahead.monthName} before. This amount would cover the same again.`;
                    figures = { amount: prefill.target, amountLabel: 'suggested set-aside' };
                } else if (ahead.ownRise) {
                    const then = ahead.source === 'hijri' ? 'around Ramadan and Lebaran' : `in ${ahead.monthName}`;
                    body = `You spent more than usual ${then} before. Setting a little aside now would help if it happens again.`;
                }
                recs.push({
                    id:   'seasonal_lookahead',
                    type: 'tip',
                    icon: '🗓️',
                    title: `${ahead.monthName} may cost more than usual`,
                    body,
                    ...(figures ? { figures } : {}),
                    cta:  { label: 'Plan a set-aside goal', href: '/recommendation?tool=goal', prefill },
                });
            }
        }

        // The CTA's one-tap sweep writes the Allocation that suppresses this nudge; nothing is auto-moved.
        const activeGoals = goals.filter(g => g.achieve !== 1);
        if (activeGoals.length > 0) {
            const lastMonthYM = now.clone().subtract(1, 'month').format('YYYY-MM');
            const [lastSnap, alreadySwept] = await Promise.all([
                Snapshot.findOne({ user: userId, yearMonth: lastMonthYM }).select('income expense').lean(),
                Allocation.exists({ user: userId, source: 'surplus', sourceKey: lastMonthYM }),
            ]);
            const surplus = lastSnap ? toCents((lastSnap.income || 0) - (lastSnap.expense || 0)) : 0;
            if (lastSnap && lastSnap.income > 0 && surplus > 0 && isMaterial(surplus, materialityFloor(lastSnap.expense)) && !alreadySwept) {
                recs.push({
                    id:   'surplus_sweep',
                    type: 'tip',
                    icon: '💰',
                    title: 'You had a surplus last month',
                    body:  'You spent less than you earned last month. Sweep some of that surplus into a goal before it blends into this month\'s spending — it stays your money, just earmarked.',
                    figures: { amount: surplus, amountLabel: 'surplus last month' },
                    cta:  { label: 'Sweep surplus to a goal', href: `/recommendation?tool=goal&sweep=${lastMonthYM}`, prefill: { amount: surplus } },
                });
            }

            // Suppressed once an Allocation exists for that income — the Windfall Planner writes it.
            const windowStart   = now.clone().subtract(45, 'days').toDate();
            const baselineStart = now.clone().subtract(365, 'days').toDate();
            const [recentIncome, baselineIncome] = await Promise.all([
                Transaction.find({ user: userId, type: 'income', time: { $gte: windowStart } })
                    .select('amount time').lean(),
                Transaction.find({ user: userId, type: 'income', time: { $gte: baselineStart } })
                    .select('amount').lean(),
            ]);
            const windfall = detectWindfall(recentIncome, baselineIncome.map(t => t.amount));
            if (windfall) {
                const handled = await Allocation.exists({ user: userId, source: 'windfall', sourceKey: windfall.transactionId });
                if (!handled) {
                    recs.push({
                        id:   `windfall_${windfall.transactionId}`,
                        type: 'info',
                        icon: '🎁',
                        title: 'Large income just landed',
                        body:  'A recent deposit is well above your usual income — a bonus or THR, perhaps. Plan a split into your goals before it gets absorbed into everyday spending.',
                        cta:  { label: 'Plan your windfall', href: '/recommendation?tool=windfall' },
                    });
                }
            }
        }

        const sorted = [
            ...recs.filter(r => r.type === 'warning'),
            ...recs.filter(r => r.type === 'info'),
            ...recs.filter(r => r.type === 'success'),
            ...recs.filter(r => r.type === 'tip'),
        ].slice(0, 5);

        return res.json({ status: 1, data: { recommendations: sorted } });
    } catch (error) {
        return fail(res, error, 'Failed to compute recommendations');
    }
};

module.exports = { getSmartRecommendations };
