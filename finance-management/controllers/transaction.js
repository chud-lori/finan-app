const moment = require('moment-timezone');
const mongoose = require('mongoose');
const escapeRegex = require('../helpers/escapeRegex');
const Balance = require('../models/balance.model');
const Transaction = require('../models/transaction.model');
const Category = require('../models/category.model');
const User = require('../models/user.model');
const logger = require("../helpers/logger");
const { fail } = require('../helpers/requestErrors');
const cache = require('../helpers/cache');
const { refreshSnapshot, applySnapshotDelta } = require('../helpers/snapshot');
const Preference = require('../models/preference.model');
const MLInsight = require('../models/mlinsight.model');
const { classifyCategories } = require('../helpers/categoryClassifier');
const { getSavingsCategoryNames } = require('../helpers/savingsCategories');
const { resolveMonthlyBudget } = require('../helpers/resolveBudget');
const { seedDefaultCategories } = require('../helpers/seedDefaultCategories');
const { toCents } = require('../helpers/toCents');
const { track } = require('../helpers/backgroundJobs');
const withOptionalTransaction = require('../helpers/withOptionalTransaction');
const {
    INCOME_WORDS,
    EXPENSE_WORDS,
    MAX_COLUMNS,
    tableRows,
    holdsRow,
    findTable,
    guessColumns,
    checkColumns,
    planColumns,
    readPlannedRow,
} = require('../helpers/csvColumns');
const { MAX_ROW_BYTES, csvText, readCells } = require('../helpers/csvReader');
const NetWorth = require('../models/netWorth.model');
const path = require('path');
const fs = require('fs');
const validTz = require('../helpers/validTz');
const {
    MAX_DESCRIPTION_LENGTH,
    MAX_CATEGORY_LENGTH,
    MAX_AMOUNT,
    sanitizeText,
    AddTransactionRequestDTO,
    AddTransactionResponseDTO,
    GetTransactionsResponseDTO,
    TransactionSummaryResponseDTO,
    RecommendationResponseDTO,
    CategoryResponseDTO,
    GetByDateResponseDTO,
    DeleteTransactionResponseDTO,
    SeedCategoryResponseDTO,
    BaseResponseDTO,
} = require('../dtos/transaction.dto');

const invalidateMLInsight = (userId, yearMonth, tz = 'UTC') => {
    const months = new Set([yearMonth]);
    const current = moment.tz(tz).format('YYYY-MM');
    if (yearMonth !== current) {
        const cutoff = moment.tz(tz).subtract(6, 'months').format('YYYY-MM');
        if (yearMonth >= cutoff) months.add(current);
    }
    // Return the promise so callers can track()/drain it in tests.
    return MLInsight.deleteMany({ user: userId, yearMonth: { $in: [...months] } }).catch(() => {});
};

// Fire-and-forget: update streak fields on the User document when a transaction is logged.
// The streak counts days the user logged something, not days the money moved, so it reads
// the clock rather than the transaction: backdating an entry must not rewrite the run.
const updateStreak = (userId, tz) => {
    const today = moment().tz(tz).format('YYYY-MM-DD');
    return User.findById(userId).then(u => {
        if (!u) return;
        if (u.streakLastDate === today) return; // already credited today
        const yesterday = moment.tz(today, 'YYYY-MM-DD', tz).subtract(1, 'day').format('YYYY-MM-DD');
        const newStreak = u.streakLastDate === yesterday ? (u.streakDays || 0) + 1 : 1;
        const newLongest = Math.max(newStreak, u.longestStreak || 0);
        return User.findByIdAndUpdate(userId, {
            streakDays: newStreak,
            streakLastDate: today,
            longestStreak: newLongest,
        }).catch(() => {});
    }).catch(() => {});
};
// Accepted inbound time formats, shared by addTransaction and patchTransaction.
const TIME_FORMATS = ['M/D/YYYY H:mm:ss', 'M/D/YYYY HH:mm:ss', 'YYYY-MM-DD HH:mm:ss', 'D/M/YYYY H:mm:ss', 'D/M/YYYY HH:mm:ss', moment.ISO_8601];

/** Parse a user-supplied time string in `tz`. Returns a moment or null. */
const parseTransactionTime = (raw, tz) => {
    for (const fmt of TIME_FORMATS) {
        const t = moment.tz(raw, fmt, true, tz);
        if (t.isValid()) return t;
    }
    return null;
};

const addTransaction = async (req, res, next) => {
    try {
        const user = req.user;

        // Validate request data
        const transactionDTO = new AddTransactionRequestDTO(req.body);
        const validationErrors = transactionDTO.validate();
        if (validationErrors.length > 0) {
            return res.status(400).json(BaseResponseDTO.error('Validation failed', validationErrors));
        }

        const nameLower = (transactionDTO.category || '').trim().toLowerCase();
        if (!nameLower) {
            return res.status(400).json(BaseResponseDTO.error('Category is required'));
        }
        // Checked again because lowercasing can lengthen a name.
        if (nameLower.length > MAX_CATEGORY_LENGTH) {
            return res.status(400).json(BaseResponseDTO.error(`category must be ${MAX_CATEGORY_LENGTH} characters or fewer`));
        }

        // Validate currency
        const processedCurrency = transactionDTO.currency.toLowerCase();
        if (processedCurrency.length !== 3 || !/^[a-z]{3}$/.test(processedCurrency)) {
            logger.error(`Add transaction ${user.id} invalid currency code: ${transactionDTO.currency}`);
            return res.status(400).json(BaseResponseDTO.error('Invalid currency code'));
        }

        // moment.tz accepts an unknown zone name and silently ignores it, so the string must be checked here.
        if (!moment.tz.zone(transactionDTO.transaction_timezone)) {
            return res.status(400).json(BaseResponseDTO.error('Invalid transaction_timezone'));
        }

        // Validate time format — try common formats
        const transactionTime = parseTransactionTime(transactionDTO.time, transactionDTO.transaction_timezone);
        if (!transactionTime) {
            logger.error(`Add transaction ${user.id} invalid time or timezone format`);
            return res.status(400).json(BaseResponseDTO.error('Invalid time or timezone format'));
        }

        // Created only once every check has passed, so a refused entry leaves no category behind.
        let category;
        try {
            category = await Category.findOneAndUpdate(
                { user: user.id, name: nameLower },
                { $setOnInsert: { user: user.id, name: nameLower, type: transactionDTO.type } },
                { upsert: true, returnDocument: 'after' }
            );
        } catch (e) {
            if (e.code === 11000) {
                category = await Category.findOne({ user: user.id, name: nameLower });
            } else {
                throw e;
            }
        }
        const resolvedCategory = category.name;

        // Fire-and-forget: classify new/unclassified categories so group is available for insights
        if (!category.groupOverridden && (category.group === 'other' || !category.group)) {
            track(classifyCategories([nameLower], user.id).then(results => {
                const r = results[nameLower];
                if (r && r.group && r.group !== 'other') {
                    return Category.updateOne(
                        { _id: category._id, groupOverridden: { $ne: true } },
                        { $set: { group: r.group, groupConfidence: r.confidence } }
                    ).catch(() => {});
                }
            }).catch(() => {}));
        }

        // Create new transaction
        const newTransaction = new Transaction({
            user: user.id,
            description: transactionDTO.description,
            amount: transactionDTO.amount,
            category: resolvedCategory,
            type: transactionDTO.type,
            currency: processedCurrency,
            time: transactionTime,
            transaction_timezone: transactionDTO.transaction_timezone
        });

        logger.info(`Add transaction: ${user.id}`);

        // Balance delta: positive for income, negative for expense
        const balanceDelta = transactionDTO.type === 'income'
            ? Number(transactionDTO.amount)
            : -Number(transactionDTO.amount);

        // Wrap Transaction save + Balance $inc in a single atomic transaction.
        // $inc on Balance is atomic at the document level, eliminating the
        // read-modify-write lost-update race condition that existed previously.
        // withOptionalTransaction falls back gracefully if no replica set.
        let savedTransaction, updatedBalance;
        try {
            ({ savedTransaction, updatedBalance } = await withOptionalTransaction(async (session) => {
                const saved = await newTransaction.save(session ? { session } : {});
                const updated = await Balance.findOneAndUpdate(
                    { user: user.id },
                    { $inc: { amount: balanceDelta } },
                    { ...(session ? { session } : {}), returnDocument: 'after' }
                );
                if (!updated) throw Object.assign(new Error('User balance not found'), { statusCode: 404 });
                return { savedTransaction: saved, updatedBalance: updated };
            }));
        } catch (err) {
            if (err.statusCode === 404) return res.status(404).json(BaseResponseDTO.error(err.message));
            throw err;
        }

        cache.invalidateUser(user.id);
        const txYearMonth = moment(transactionTime).tz(transactionDTO.transaction_timezone).format('YYYY-MM');
        // Incremental snapshot delta — faster than full recompute for single adds
        track(applySnapshotDelta(user.id, txYearMonth, {
            incomeDelta:  transactionDTO.type === 'income'  ? Number(transactionDTO.amount) : 0,
            expenseDelta: transactionDTO.type === 'expense' ? Number(transactionDTO.amount) : 0,
            category:     transactionDTO.type === 'expense' ? resolvedCategory : null,
            tz:           transactionDTO.transaction_timezone,
        })); // fire-and-forget
        track(invalidateMLInsight(user.id, txYearMonth, transactionDTO.transaction_timezone)); // fire-and-forget
        track(updateStreak(user.id, transactionDTO.transaction_timezone)); // fire-and-forget
        track(User.findByIdAndUpdate(user.id, { lastActivityAt: new Date(), lastActivityType: 'Added transaction' }).catch(() => {}));
        logger.info(`Add transaction response: ${user.id} success`);

        // Return DTO response
        const responseDTO = new AddTransactionResponseDTO(savedTransaction, updatedBalance);
        res.status(201).json(BaseResponseDTO.success('Transaction created successfully', responseDTO));

    } catch (error) {
        return fail(res, error);
    }
}


const getUserTransaction = async (req, res, next) => {
    try {
        logger.info(`Get user transaction: ${req.user.id}`);

        // Coerce query params to strings. Express's qs parser turns `?category[$ne]=x`
        // into an object; passing that to escapeRegex/.trim() would throw a 500 (and
        // spam the error log). Non-strings are ignored, not run as Mongo operators.
        const asString = (v) => (typeof v === 'string' ? v : undefined);
        const month    = asString(req.query.month);
        const category = asString(req.query.category);
        const search   = asString(req.query.search);
        const sortBy   = ['description', 'amount', 'time'].includes(req.query.sortBy) ? req.query.sortBy : 'time';
        const order    = req.query.order === 'asc' ? 1 : -1;
        const page     = Math.max(1, parseInt(req.query.page)  || 1);
        const limit    = Math.min(100, Math.max(1, parseInt(req.query.limit) || 20));
        const userTz   = validTz(req.query.tz);

        let filter = { user: req.user.id };
        let monthRange;

        if (month) {
            const startDate = moment.tz(month, 'YYYY-MM', userTz).startOf('month').toDate();
            const endDate   = moment.tz(month, 'YYYY-MM', userTz).endOf('month').toDate();
            monthRange = { $gte: startDate, $lte: endDate };
            // scope=all widens the list only: the totals below still describe the month.
            if (req.query.scope !== 'all') filter.time = monthRange;
        }

        if (category) {
            filter.category = { $regex: new RegExp(`^${escapeRegex(category)}$`, 'i') };
        }

        if (search) {
            filter.description = { $regex: new RegExp(escapeRegex(search.trim()), 'i') };
        }

        if (req.params.type) {
            if (!['income', 'expense'].includes(req.params.type)) {
                return res.status(404).json(BaseResponseDTO.error('Invalid transaction type'));
            }
            filter.type = req.params.type;
        }

        // Monthly totals use only the month filter (not search/category) so stat cards reflect the whole month
        // aggregate() does not auto-cast string IDs to ObjectId — must cast explicitly
        const monthFilter = { user: Transaction.base.Types.ObjectId.createFromHexString(req.user.id) };
        if (month) monthFilter.time = monthRange;

        const [total, transactions, balance, monthTotals, savingsNames, monthlyBudget] = await Promise.all([
            Transaction.countDocuments(filter),
            Transaction.find(filter)
                .sort({ [sortBy]: order, _id: order })
                .skip((page - 1) * limit)
                .limit(limit)
                .exec(),
            Balance.findOne({ user: req.user.id }).exec(),
            Transaction.aggregate([
                { $match: monthFilter },
                // Grouped by category as well as type so savings-group outflow can be
                // dropped below without a second query to resolve the names first.
                { $group: { _id: { type: '$type', category: '$category' }, total: { $sum: '$amount' } } }
            ]),
            getSavingsCategoryNames(req.user.id),
            resolveMonthlyBudget(req.user.id, month),
        ]);

        if (!balance) {
            return res.status(404).json(BaseResponseDTO.error('User balance not found'));
        }

        const sumRows = (rows) => toCents(rows.reduce((sum, r) => sum + r.total, 0));
        const monthlyIncome  = sumRows(monthTotals.filter(r => r._id.type === 'income'));
        // Savings-group outflow is retained, not spent, so it is not what the budget caps.
        const monthlyExpense = sumRows(monthTotals.filter(r =>
            r._id.type === 'expense' && !savingsNames.has((r._id.category || '').toLowerCase())
        ));

        const totalPages = Math.ceil(total / limit) || 1;
        const responseDTO = new GetTransactionsResponseDTO(transactions, balance, { total, page, totalPages, limit });
        responseDTO.monthlyIncome  = monthlyIncome;
        responseDTO.monthlyExpense = monthlyExpense;
        responseDTO.monthlyBudget  = monthlyBudget;
        logger.info(`Get user transaction Response: ${req.user.id} retrieved`);
        res.status(200).json(BaseResponseDTO.success('User transactions retrieved', responseDTO));

    } catch (error) {
        return fail(res, error);
    }
}


const getByDate = async (req, res, next) => {
    try {
        const date   = req.params.date;
        const userTz = validTz(req.query.tz);

        const startOfDay = moment.tz(date, 'YYYY-MM-DD', userTz).startOf('day').toDate();
        const endOfDay   = moment.tz(date, 'YYYY-MM-DD', userTz).endOf('day').toDate();

        const transactions = await Transaction.find({
            user: req.user.id,
            time: { $gte: startOfDay, $lte: endOfDay }
        }).exec();

        // Return DTO response
        const responseDTO = new GetByDateResponseDTO(transactions);
        res.status(200).json(BaseResponseDTO.success(`Transactions at ${date}`, responseDTO));

    } catch (error) {
        return fail(res, error);
    }
}

const getByTimeRange = async (req, res, next) => {
    try {
        const start  = req.params.start;
        const end    = req.params.end;
        const userTz = validTz(req.query.tz);

        const startDate = moment.tz(start, 'YYYY-MM-DD', userTz).startOf('day').toDate();
        const endDate   = moment.tz(end,   'YYYY-MM-DD', userTz).endOf('day').toDate();

        const transactions = await Transaction.find({
            user: req.user.id,
            time: { $gte: startDate, $lte: endDate }
        }).exec();

        // Calculate income and expense totals
        const expenseTransactions = transactions.filter(t => t.type === 'expense');
        const incomeTransactions = transactions.filter(t => t.type === 'income');

        const expense = expenseTransactions.reduce((total, curVal) => total + curVal.amount, 0);
        const income = incomeTransactions.reduce((total, curVal) => total + curVal.amount, 0);

        // Return DTO response
        const responseDTO = new TransactionSummaryResponseDTO(income, expense, transactions);
        res.status(200).json(BaseResponseDTO.success('Transaction summary by date range', responseDTO));

    } catch (error) {
        return fail(res, error);
    }
}

const deleteTransaction = async (req, res, next) => {
    try {
        let deletedTransaction;
        try {
            deletedTransaction = await withOptionalTransaction(async (session) => {
                const deleted = await Transaction.findOneAndDelete(
                    { _id: req.params.id, user: req.user.id },
                    session ? { session } : {}
                );
                if (!deleted) throw Object.assign(new Error('Transaction not found'), { statusCode: 404 });

                // Reverse the balance effect: income removal lowers balance, expense removal raises it
                const balanceDelta = deleted.type === 'income'
                    ? -Number(deleted.amount)
                    : Number(deleted.amount);

                const updated = await Balance.findOneAndUpdate(
                    { user: req.user.id },
                    { $inc: { amount: balanceDelta } },
                    { ...(session ? { session } : {}), returnDocument: 'after' }
                );
                if (!updated) throw Object.assign(new Error('User balance not found'), { statusCode: 404 });

                return deleted;
            });
        } catch (err) {
            if (err.statusCode) return res.status(err.statusCode).json(BaseResponseDTO.error(err.message));
            throw err;
        }

        cache.invalidateUser(req.user.id);
        const delTxTz = deletedTransaction.transaction_timezone || 'UTC';
        const delYearMonth = moment(deletedTransaction.time).tz(delTxTz).format('YYYY-MM');
        // Full recompute on delete — incremental reversal risks inconsistency if snapshot was already stale
        track(refreshSnapshot(req.user.id, delYearMonth, delTxTz)); // fire-and-forget
        track(invalidateMLInsight(req.user.id, delYearMonth, delTxTz)); // fire-and-forget
        track(User.findByIdAndUpdate(req.user.id, { lastActivityAt: new Date(), lastActivityType: 'Deleted transaction' }).catch(() => {}));

        const responseDTO = new DeleteTransactionResponseDTO(deletedTransaction);
        res.status(200).json(BaseResponseDTO.success('Transaction deleted successfully', responseDTO));

    } catch (error) {
        return fail(res, error);
    }
}

const patchTransaction = async (req, res) => {
    try {
        const { id } = req.params;
        const { description, category, amount, time, transaction_timezone } = req.body;

        if (description === undefined && category === undefined && amount === undefined && time === undefined) {
            return res.status(400).json(BaseResponseDTO.error('Provide description, category, amount or time to update'));
        }

        const existing = await Transaction.findOne({ _id: id, user: req.user.id }).lean();
        if (!existing) {
            return res.status(404).json(BaseResponseDTO.error('Transaction not found'));
        }

        const update = {};
        if (description !== undefined) {
            const cleaned = sanitizeText(description);
            if (typeof cleaned !== 'string' || !cleaned) {
                return res.status(400).json(BaseResponseDTO.error('description must be a non-empty string'));
            }
            // findOneAndUpdate skips schema validators, so the cap has to be checked here too.
            if (cleaned.length > MAX_DESCRIPTION_LENGTH) {
                return res.status(400).json(BaseResponseDTO.error(`description must be ${MAX_DESCRIPTION_LENGTH} characters or fewer`));
            }
            update.description = cleaned;
        }
        if (category !== undefined) {
            const exists = (name) => Category.findOne({ user: req.user.id, name: { $regex: new RegExp(`^${escapeRegex(name)}$`, 'i') } }).lean();
            const typed = typeof category === 'string' ? category.trim() : '';
            // As typed first: a name stored before names were cleaned can hold a tag.
            const isStored = typed && typed.length <= MAX_CATEGORY_LENGTH && await exists(typed);
            const name = isStored ? typed : sanitizeText(typed);
            if (!name) {
                return res.status(400).json(BaseResponseDTO.error('category must be a non-empty string'));
            }
            if (name.length > MAX_CATEGORY_LENGTH) {
                return res.status(400).json(BaseResponseDTO.error(`category must be ${MAX_CATEGORY_LENGTH} characters or fewer`));
            }
            if (!isStored && !await exists(name)) {
                return res.status(400).json(BaseResponseDTO.error(`Category "${name}" not found`));
            }
            update.category = name.toLowerCase();
        }

        if (amount !== undefined) {
            const nextAmount = typeof amount === 'number' || typeof amount === 'string' ? Number(amount) : NaN;
            if (!Number.isFinite(nextAmount) || nextAmount <= 0) {
                return res.status(400).json(BaseResponseDTO.error('amount must be a positive number'));
            }
            if (nextAmount > MAX_AMOUNT) {
                return res.status(400).json(BaseResponseDTO.error(`amount must be ${MAX_AMOUNT} or less`));
            }
            update.amount = nextAmount;
        }

        const nextTz = transaction_timezone || existing.transaction_timezone || 'UTC';
        if (time !== undefined) {
            if (transaction_timezone !== undefined && (typeof nextTz !== 'string' || !moment.tz.zone(nextTz))) {
                return res.status(400).json(BaseResponseDTO.error('Invalid transaction_timezone'));
            }
            const parsed = typeof time === 'string' ? parseTransactionTime(time, nextTz) : null;
            if (!parsed) {
                return res.status(400).json(BaseResponseDTO.error('Invalid time format'));
            }
            update.time = parsed.toDate();
            if (transaction_timezone !== undefined) update.transaction_timezone = nextTz;
        }

        update.updatedAt = new Date();
        // The old values come from the update itself: `existing` can be stale by now if another edit overlapped.
        const before = await withOptionalTransaction(async (session) => {
            const old = await Transaction.findOneAndUpdate(
                { _id: id, user: req.user.id },
                { $set: update },
                { ...(session ? { session } : {}), returnDocument: 'before', timestamps: false }
            ).lean();
            if (!old) throw Object.assign(new Error('Transaction not found'), { statusCode: 404 });

            const change = update.amount === undefined ? 0 : update.amount - Number(old.amount);
            if (change !== 0) {
                const bal = await Balance.findOneAndUpdate(
                    { user: req.user.id },
                    { $inc: { amount: old.type === 'income' ? change : -change } },
                    session ? { session } : {}
                );
                if (!bal) throw Object.assign(new Error('User balance not found'), { statusCode: 404 });
            }
            return old;
        });
        const txn = { ...before, ...update };

        // A patch can change the category, the amount, or move the transaction into
        // another month — all of which invalidate the cached analytics and both the
        // old and new month's snapshot.
        cache.invalidateUser(req.user.id);
        const oldTz        = before.transaction_timezone || 'UTC';
        const oldYearMonth = moment(before.time).tz(oldTz).format('YYYY-MM');
        const newYearMonth = moment(txn.time).tz(txn.transaction_timezone || 'UTC').format('YYYY-MM');

        track(refreshSnapshot(req.user.id, oldYearMonth, oldTz)); // fire-and-forget
        track(invalidateMLInsight(req.user.id, oldYearMonth, oldTz));
        if (newYearMonth !== oldYearMonth) {
            track(refreshSnapshot(req.user.id, newYearMonth, txn.transaction_timezone || 'UTC'));
            track(invalidateMLInsight(req.user.id, newYearMonth, txn.transaction_timezone || 'UTC'));
        }

        logger.info(`Transaction patched: id=${id} user=${req.user.id}`);
        res.status(200).json(BaseResponseDTO.success('Transaction updated', { transaction: txn }));
    } catch (e) {
        if (e.statusCode === 404) return res.status(404).json(BaseResponseDTO.error(e.message));
        return fail(res, e, 'Failed to update transaction');
    }
};

const getRecommendation = async (req, res, next) => {
    try {
        const monthlyBudget = req.body.monthly;
        const desiredSpend = req.body.spend;

        if (!Number.isFinite(monthlyBudget) || monthlyBudget <= 0) {
            return res.status(400).json(BaseResponseDTO.error('Invalid monthly budget'));
        }
        // Unchecked, a negative amount came back as "go ahead".
        if (!Number.isFinite(desiredSpend) || desiredSpend < 0) {
            return res.status(400).json(BaseResponseDTO.error('Invalid spend amount'));
        }

        const userTz = validTz(req.query.tz);
        const now = moment().tz(userTz);
        const startOfMonth = now.clone().startOf('month').toDate();
        const endOfMonth = now.clone().endOf('month').toDate();
        const daysInMonth = now.daysInMonth();
        const daysElapsed = Math.max(now.date(), 1);
        const daysRemaining = daysInMonth - daysElapsed;

        const [transactions, savingsNames, netWorth, balanceDoc] = await Promise.all([
            Transaction.find({
                user: req.user.id,
                type: 'expense',
                time: { $gte: startOfMonth, $lte: endOfMonth }
            }).exec(),
            getSavingsCategoryNames(req.user.id),
            NetWorth.findOne({ user: req.user.id }).lean(),
            Balance.findOne({ user: req.user.id }).select('amount').lean(),
        ]);

        // Savings transfers are retained, not spent, so counting them inflates the burn rate.
        const actualSpend = transactions
            .filter(t => !savingsNames.has((t.category || '').toLowerCase()))
            .reduce((sum, t) => sum + t.amount, 0);
        const dailyBurnRate = actualSpend / daysElapsed;
        const projectedTotal = toCents(actualSpend + dailyBurnRate * daysRemaining);
        const budgetRemaining = toCents(monthlyBudget - projectedTotal);
        const fitsBudget = budgetRemaining >= desiredSpend;

        // A net worth cash row is seeded from Balance, so the two are alternatives and never summed.
        const assets = netWorth?.assets || [];
        const cashRows = assets.filter(a => a.type === 'cash');
        const liveBalance = toCents(balanceDoc?.amount ?? 0);
        const cashSource = cashRows.length
            ? { from: 'networth', amount: toCents(cashRows.reduce((sum, a) => sum + (a.amount || 0), 0)), savedAt: netWorth.updatedAt }
            : { from: 'balance', amount: Math.max(liveBalance, 0), savedAt: null };
        const cashOnHand = cashSource.amount;
        // Property, vehicle and receivable rows stay out: none turns into money on the timescale of a purchase decision.
        const investments = toCents(assets
            .filter(a => a.type === 'investment')
            .reduce((sum, a) => sum + (a.amount || 0), 0));
        const emergencyFund = toCents(assets
            .filter(a => a.type === 'emergency_fund')
            .reduce((sum, a) => sum + (a.amount || 0), 0));

        const coveredByCash = desiredSpend <= cashOnHand;
        const coveredByInvestments = !coveredByCash && desiredSpend <= toCents(cashOnHand + investments);
        const coveredWithEmergency = !coveredByCash && !coveredByInvestments
            && desiredSpend <= toCents(cashOnHand + investments + emergencyFund);
        const knowsBalances = cashOnHand > 0 || investments > 0 || emergencyFund > 0;

        // Only the first verdict is about the budget. The rest ask whether the money exists.
        let verdict;
        if (fitsBudget) verdict = 'fits_budget';
        else if (!knowsBalances) verdict = 'over_budget';
        else if (coveredByCash) verdict = 'from_savings';
        else if (coveredByInvestments) verdict = 'from_investments';
        else if (coveredWithEmergency) verdict = 'uses_emergency_fund';
        else verdict = 'not_enough';

        const canAfford = (fitsBudget || coveredByCash || coveredByInvestments) ? 1 : 0;

        // A line drawn from a handful of days is noise; early spend is front-loaded by rent.
        const projectionConfidence = daysElapsed >= 10 ? 'ok' : 'low';

        // Savings rate with and without the purchase
        const savingsRateWithout = monthlyBudget > 0
            ? Math.round(((monthlyBudget - projectedTotal) / monthlyBudget) * 100)
            : 0;
        const savingsRateWith = monthlyBudget > 0
            ? Math.round(((monthlyBudget - projectedTotal - desiredSpend) / monthlyBudget) * 100)
            : 0;

        // Spending velocity vs expected daily rate
        const expectedDaily = monthlyBudget / daysInMonth;
        const velocityRatio = expectedDaily > 0 ? dailyBurnRate / expectedDaily : 1;
        const velocityStatus = velocityRatio > 1.3 ? 'very_fast' : velocityRatio > 1.1 ? 'fast' : 'on_track';

        const responseDTO = new RecommendationResponseDTO({
            actualSpend,
            projectedTotal,
            budgetRemaining,
            desiredSpend,
            dailyBurnRate: Math.round(dailyBurnRate),
            daysElapsed,
            daysRemaining,
            savingsRateWithout,
            savingsRateWith,
            velocityStatus,
            canAfford,
            verdict,
            cashOnHand,
            cashSource,
            liveBalance,
            investments,
            emergencyFund,
            knowsBalances,
            projectionConfidence,
        });

        res.status(200).json(BaseResponseDTO.success('Budget recommendation', responseDTO));

    } catch (error) {
        return fail(res, error);
    }
}

const seedCategory = async (req, res, next) => {
    try {
        logger.info("Seed category");
        const categories = await seedDefaultCategories(req.user.id);
        const responseDTO = new SeedCategoryResponseDTO(categories);
        res.status(200).json(BaseResponseDTO.success('Categories seeded successfully', responseDTO));
    } catch (error) {
        return fail(res, error);
    }
}

const RECENT_WINDOW_DAYS = 90;
const SUGGESTION_WINDOW_DAYS = 180;
const RECENT_HALF_LIFE_DAYS = 14;
const DAY_MS = 24 * 60 * 60 * 1000;

// Used today (in tz) first, then by recency-decayed use count, ties by name; unused keep their order.
const rankByRecentUse = async (userId, names, type, tz) => {
    const now = new Date();
    const todayStart = moment.tz(now, tz).startOf('day').toDate();
    const tomorrowStart = moment.tz(now, tz).startOf('day').add(1, 'day').toDate();
    const match = {
        user: new mongoose.Types.ObjectId(userId),
        time: { $gte: new Date(now.getTime() - RECENT_WINDOW_DAYS * DAY_MS), $lt: tomorrowStart },
    };
    if (type) match.type = type;

    const usage = await Transaction.aggregate([
        { $match: match },
        { $group: {
            _id: '$category',
            score: { $sum: { $exp: { $multiply: [
                -Math.LN2 / (RECENT_HALF_LIFE_DAYS * DAY_MS),
                { $max: [0, { $subtract: [now, '$time'] }] },
            ] } } },
            usedToday: { $max: { $cond: [{ $gte: ['$time', todayStart] }, 1, 0] } },
        } },
    ]);

    const byName = new Map(usage.map(u => [u._id, u]));
    return [...names].sort((a, b) => {
        const ua = byName.get(a), ub = byName.get(b);
        if (!ua || !ub) return (ua ? 0 : 1) - (ub ? 0 : 1);
        return (ub.usedToday - ua.usedToday) || (ub.score - ua.score) || a.localeCompare(b);
    });
};

const getCategory = async (req, res, next) => {
    try {
        logger.info(`Get list of category`);
        const search = typeof req.query.search === 'string' ? req.query.search : '';
        const typeFilter = req.query.type; // 'income' | 'expense' | undefined

        // Passive top-up for existing users who have no categories yet
        if (!search && !typeFilter) {
            const count = await Category.countDocuments({ user: req.user.id });
            if (count === 0) {
                await seedDefaultCategories(req.user.id).catch(err =>
                    logger.error(`Auto-seed categories error for user ${req.user.id}: ${err.message}`)
                );
            }
        }

        const query = { user: req.user.id };
        if (search) {
            query.name = { $regex: `^${escapeRegex(search)}`, $options: 'i' };
        }
        if (typeFilter === 'income' || typeFilter === 'expense') {
            query.$or = [{ type: typeFilter }, { type: { $exists: false } }];
        }

        const categories = await Category.find(query).select('name -_id').lean();

        // Extract just the 'name' values into an array
        let categoryNames = categories.map(cat => cat.name);
        if (req.query.sort === 'recent') {
            const type = typeFilter === 'income' || typeFilter === 'expense' ? typeFilter : null;
            categoryNames = await rankByRecentUse(req.user.id, categoryNames, type, validTz(req.query.tz));
        }

        const responseDTO = new CategoryResponseDTO(categoryNames);
        res.status(200).json(BaseResponseDTO.success('Categories retrieved', responseDTO));

    } catch (error) {
        return fail(res, error);
    }
}


const getSuggestedCategories = async (req, res, next) => {
    try {
        const userId = req.user.id;
        // Client sends its local hour (0-23) so we score against the user's actual time of day
        const askedHour = parseInt(req.query.hour, 10);
        const hour = Number.isNaN(askedHour) ? new Date().getHours() : Math.min(23, Math.max(0, askedHour));
        // Optional type filter — suggestions are scoped to income or expense separately
        const type = ['income', 'expense'].includes(req.query.type) ? req.query.type : null;

        // Map hour → named bucket
        const bucket =
            hour >= 5  && hour < 11 ? 'morning'   :
            hour >= 11 && hour < 16 ? 'afternoon'  :
            hour >= 16 && hour < 21 ? 'evening'    : 'night';

        const matchFilter = {
            user: Transaction.base.Types.ObjectId.createFromHexString(userId),
            time: { $gte: new Date(Date.now() - SUGGESTION_WINDOW_DAYS * DAY_MS) },
        };
        if (type) matchFilter.type = type;

        // Aggregate user transactions for the given type grouped by category.
        // Score = overall frequency  +  2× bonus when the transaction's hour bucket matches now.
        const agg = await Transaction.aggregate([
            { $match: matchFilter },
            { $addFields: {
                // Extract hour in each transaction's own recorded timezone so past
                // breakfast / dinner categories match regardless of where they were recorded
                txHour: { $hour: { date: '$time', timezone: { $ifNull: ['$transaction_timezone', 'UTC'] } } }
            }},
            { $addFields: {
                txBucket: { $switch: {
                    branches: [
                        { case: { $and: [{ $gte: ['$txHour', 5]  }, { $lt: ['$txHour', 11] }] }, then: 'morning'   },
                        { case: { $and: [{ $gte: ['$txHour', 11] }, { $lt: ['$txHour', 16] }] }, then: 'afternoon'  },
                        { case: { $and: [{ $gte: ['$txHour', 16] }, { $lt: ['$txHour', 21] }] }, then: 'evening'    },
                    ],
                    default: 'night'
                }}
            }},
            { $group: {
                _id: '$category',
                freq:      { $sum: 1 },
                timeMatch: { $sum: { $cond: [{ $eq: ['$txBucket', bucket] }, 1, 0] } }
            }},
            { $addFields: { score: { $add: ['$freq', { $multiply: ['$timeMatch', 2] }] } } },
            { $sort: { score: -1 } },
            { $limit: 3 }
        ]);

        const suggestions = agg.map(r => r._id);
        res.status(200).json(BaseResponseDTO.success('Suggested categories', { suggestions, bucket }));

    } catch (error) {
        return fail(res, error);
    }
}

const PAST_ENTRIES_READ = 500;
const PAST_DESCRIPTIONS_SENT = 200;

const pastDescriptions = async (userId, type) => {
    const entries = await Transaction.find({ user: userId, type })
        .sort({ time: -1 }).limit(PAST_ENTRIES_READ).select('description category -_id').lean();

    const seen = new Map();
    for (const { description, category } of entries) {
        const key = description.trim().toLowerCase();
        if (!seen.has(key)) seen.set(key, { description, uses: new Map() });
        const { uses } = seen.get(key);
        uses.set(category, (uses.get(category) || 0) + 1);
    }

    // The sort is stable, so equal counts keep the newest category first.
    return [...seen.values()].slice(0, PAST_DESCRIPTIONS_SENT).map(({ description, uses }) => ({
        description,
        category: [...uses].sort((a, b) => b[1] - a[1])[0][0],
        type,
    }));
};

// Takes no search text: the browser does the matching, so what is being typed never reaches a URL or a log.
const getPastDescriptions = async (req, res, next) => {
    try {
        const [income, expense] = await Promise.all([
            pastDescriptions(req.user.id, 'income'),
            pastDescriptions(req.user.id, 'expense'),
        ]);
        res.status(200).json(BaseResponseDTO.success('Past descriptions', { descriptions: [...income, ...expense] }));
    } catch (error) {
        return fail(res, error);
    }
}

// Our own export opens with a title block, and line 1 is taken as the header,
// so the real header has to be found before parsing or every column key is wrong.
const HEADER_HINTS = ['description', 'title', 'amount', 'type', 'category'];

const MAX_IMPORT_ROWS = 20_000;

const stripPreamble = (text) => {
    // Lines and their line breaks take turns, so what comes before the header can be measured.
    const parts = text.split(/(\r?\n)/, 2 * MAX_IMPORT_ROWS);
    const headerAt = parts.findIndex((line) => {
        if (line.length > MAX_ROW_BYTES) return false;
        const cells = line.toLowerCase().split(',').map((c) => c.replace(/"/g, '').trim());
        return HEADER_HINTS.filter((h) => cells.includes(h)).length >= 2;
    });
    if (headerAt <= 0) return text;
    return text.slice(parts.slice(0, headerAt).join('').length).replace(/\r\n/g, '\n');
};

// A failed row costs one message, so an all-invalid file would otherwise return one per row.
const MAX_REPORTED_ERRORS = 100;

// `failed` still counts every bad row; only the message list is bounded.
const pushError = (results, message) => {
    if (results.errors.length < MAX_REPORTED_ERRORS) results.errors.push(message);
    else results.errorsOmitted = (results.errorsOmitted || 0) + 1;
};

const refuseFile = (file, problem) =>
    Object.assign(new Error(`"${file.originalname}" ${problem} Nothing was imported.`), { statusCode: 400 });

const isBlank = (row) => Object.values(row).every((cell) => !cell.trim());

// Rows keyed by the names in the header. A cell past the last name keeps its place as its name.
const namedRows = function* (text) {
    let names;
    for (const cells of readCells(text)) {
        if (names) {
            const row = {};
            cells.forEach((cell, i) => {
                const name = names[i] ?? `_${i}`;
                if (!UNSAFE_NAMES.has(name)) row[name] = cell;
            });
            yield row;
        }
        names ??= cells;
    }
};
const UNSAFE_NAMES = new Set(['__proto__', 'constructor', 'prototype']);

// Other requests get a turn this often, whether a file has millions of blank lines or a few enormous ones.
const TURN_MS = 20;

// Yields each row with its number in the file. Blank rows are left out but still numbered.
// With a table from findTable, a row is a list of cells instead of being keyed by name.
const readCsvRows = async function* (file, table) {
    const rows = table ? tableRows(file.buffer, table) : namedRows(stripPreamble(csvText(file.buffer)));
    const badQuote = (row) => refuseFile(file, `has a quote mark in row ${row} that does not close where its cell ends.`);
    let count = 0;
    let rowNum = table && !table.hasHeader ? 0 : 1; // the header
    let turnStart = performance.now();
    try {
        for (const row of rows) {
            rowNum++;
            if (performance.now() - turnStart > TURN_MS) {
                await new Promise(resolve => setImmediate(resolve));
                turnStart = performance.now();
            }
            if (isBlank(row)) continue;
            if (table && holdsRow(row, table.separator)) throw badQuote(rowNum);
            if (++count > MAX_IMPORT_ROWS) break;
            yield { row, rowNum };
        }
    } catch (err) {
        if (err.reason === 'quote') throw badQuote(rowNum + 1);
        if (err.reason !== 'long') throw err;
        logger.warn('Import CSV: a row is too long');
        throw refuseFile(file, `has a row over ${MAX_ROW_BYTES / 1024} KB, which is too long to read. A missing closing quote can cause this.`);
    }
    if (count > MAX_IMPORT_ROWS) {
        throw refuseFile(file, `has more than ${MAX_IMPORT_ROWS.toLocaleString('en-US')} rows. Split it into smaller files.`);
    }
};

const TIME_FORMATS_IMPORT = [
    'M/D/YYYY H:mm:ss',
    'YYYY-MM-DD HH:mm:ss',
    'D/M/YYYY H:mm:ss',
    'YYYY-MM-DD',
    'M/D/YYYY',
    moment.ISO_8601,
];

// A single separator before exactly three digits stays a thousands separator, because "1.234" is
// genuinely ambiguous and reading it as a fraction would change what existing imports already mean.
const parseAmount = (str) => {
    if (typeof str === 'number') return str;
    const cleaned = String(str).replace(/[^\d.,-]/g, '');
    const lastDot = cleaned.lastIndexOf('.');
    const lastComma = cleaned.lastIndexOf(',');
    let decimalAt = -1;
    if (lastDot >= 0 && lastComma >= 0) {
        decimalAt = Math.max(lastDot, lastComma);
    } else if (lastDot >= 0 || lastComma >= 0) {
        const at = lastDot >= 0 ? lastDot : lastComma;
        const separator = lastDot >= 0 ? '.' : ',';
        const count = cleaned.split(separator).length - 1;
        if (count === 1 && cleaned.length - at - 1 !== 3) decimalAt = at;
    }
    if (decimalAt < 0) return Number(cleaned.replace(/[.,]/g, ''));
    return Number(`${cleaned.slice(0, decimalAt).replace(/[.,]/g, '')}.${cleaned.slice(decimalAt + 1)}`);
};

// Larger chunks were barely faster and held enough documents at once to raise peak memory.
const IMPORT_CHUNK_SIZE = 100;

const importedType = (raw) => {
    const word = raw.toLowerCase();
    if (INCOME_WORDS.has(word)) return 'income';
    return EXPENSE_WORDS.has(word) ? 'expense' : null;
};

// A cell can be megabytes long, so an error repeats only its start.
const shortCell = (text) => text.slice(0, 40);

// Returns the fields to save, or { rowNum, error } for a row that cannot be used.
const readImportRow = (row, rowNum, { fallbackTz, fallbackCurrency, storedCategories }) => {
    const description = sanitizeText(row['Title'] || row['Description'] || row['title'] || row['description'] || '');
    const categoryRaw = (row['Category'] || row['category'] || '').trim().toLowerCase();
    // As written first: a name stored before names were cleaned can hold a tag.
    const category = storedCategories.has(categoryRaw) ? categoryRaw : sanitizeText(categoryRaw);
    const amountRaw = row['Amount'] || row['amount'] || '0';
    const typeRaw = (row['Type'] || row['type'] || '').trim();
    const timeRaw = (row['Date & Time'] || row['Timestamp'] || row['Date'] || row['Time'] || row['date & time'] || row['time'] || '').trim();
    const rowTzRaw = (row['Timezone'] || row['timezone'] || '').trim();
    const rowCurrencyRaw = (row['Currency'] || row['currency'] || '').trim().toLowerCase();
    // Checked against moment.tz.zone directly: validTz returns 'UTC' for a bad zone, never a falsy value.
    const timezone = (rowTzRaw && moment.tz.zone(rowTzRaw)) ? rowTzRaw : fallbackTz;

    if (!description) return { rowNum, error: 'description is empty' };

    const amount = parseAmount(amountRaw);
    if (isNaN(amount) || amount <= 0 || amount > MAX_AMOUNT) return { rowNum, error: `invalid amount "${shortCell(amountRaw)}"` };

    const type = importedType(typeRaw);
    if (!type) return { rowNum, error: `unknown type "${shortCell(typeRaw)}", use income or expense` };

    if (!category) return { rowNum, error: 'category is empty' };
    if (category.length > MAX_CATEGORY_LENGTH) return { rowNum, error: `category must be ${MAX_CATEGORY_LENGTH} characters or fewer` };

    let time = null;
    for (const fmt of TIME_FORMATS_IMPORT) {
        const t = moment.tz(timeRaw, fmt, true, timezone);
        if (t.isValid()) { time = t; break; }
    }
    // fallback: lenient parse
    if (!time) {
        const t = moment.tz(timeRaw, timezone);
        if (t.isValid()) time = t;
    }
    if (!time) return { rowNum, error: `invalid time "${shortCell(timeRaw)}"` };

    return {
        rowNum,
        description,
        amount,
        category,
        type,
        currency: /^[a-z]{3}$/.test(rowCurrencyRaw) ? rowCurrencyRaw : fallbackCurrency,
        time: time.toDate(),
        timezone,
        ym: time.format('YYYY-MM'),
    };
};

// The export writes whole seconds and quotes a leading = + - or @, and the import joins lines with \n, so none of these count.
const wholeSecond = (time) => Math.floor(time.getTime() / 1000);
const entryKey = ({ time, amount, currency, type, description }) => {
    // Cleaned here as well, because entries saved by older imports were not.
    const text = sanitizeText(description).replace(/^'(?=[=+\-@])/, '').replace(/\r\n?/g, '\n');
    return `${wholeSecond(time)}|${amount}|${currency?.toLowerCase()}|${type}|${text}`;
};

// A bank row with only a date is saved at midnight in the zone of the browser, so its day is compared and not its second.
const bankEntryKey = (entry, timezone) => {
    const local = moment.tz(entry.time, validTz(timezone));
    const isMidnight = local.valueOf() === local.clone().startOf('day').valueOf();
    return isMidnight ? entryKey({ ...entry, time: new Date(Date.UTC(local.year(), local.month(), local.date())) }) + '|day' : entryKey(entry);
};

// How many times each entry is already in the ledger, over the dates the rows cover.
const countLedgerEntries = async (userId, rows, keyOf, margin) => {
    const counts = new Map();
    let first = Infinity;
    let last = -Infinity;
    for (const { time } of rows) {
        if (!time) continue;
        first = Math.min(first, wholeSecond(time));
        last = Math.max(last, wholeSecond(time));
    }
    if (first > last) return counts;

    const range = { $gte: new Date(first * 1000 - margin), $lt: new Date((last + 1) * 1000 + margin) };
    const saved = Transaction.find({ user: userId, time: range }).select('time amount currency type description transaction_timezone -_id').lean()
        // The default batch of 1000 raised peak memory by about 200 MB on a large ledger.
        .cursor({ batchSize: 100 });
    for await (const entry of saved) {
        const key = keyOf(entry, entry.transaction_timezone);
        counts.set(key, (counts.get(key) || 0) + 1);
    }
    return counts;
};

const SAVE_FAILED = 'this row could not be saved, try importing the file again';

const signedAmount = ({ type, amount }) => (type === 'income' ? amount : -amount);

// Saves the docs and moves the balance by what was saved, together. Resolves to the Set of docs that were refused.
const saveBatch = async (userId, docs) => {
    const refused = new Set();
    // No writeErrors means nothing says which rows landed, so none of them count.
    const refuse = (tried, err) => {
        logger.error(`Import CSV: user ${userId}, batch refused: ${err.message}`);
        if (err.writeErrors?.length) err.writeErrors.forEach(e => refused.add(tried[e.index]));
        else tried.forEach(doc => refused.add(doc));
    };
    const addToBalance = async (rows, sign, session) => {
        const change = sign * rows.reduce((sum, doc) => sum + signedAmount(doc), 0);
        const updated = await Balance.findOneAndUpdate({ user: userId }, { $inc: { amount: change } }, session ? { session } : {});
        if (!updated) throw new Error('User balance not found');
    };

    let left = docs;
    while (left.length > 0) {
        try {
            await withOptionalTransaction(async (session) => {
                await addToBalance(left, 1, session);
                try {
                    await Transaction.insertMany(left, { ordered: false, ...(session ? { session } : {}) });
                } catch (err) {
                    if (session) throw err;
                    // Without a transaction the good rows are already in, so only the refused ones come back out.
                    refuse(left, err);
                    await addToBalance([...refused], -1, null);
                }
            });
            return refused;
        } catch (err) {
            // One refused row undoes the whole batch in a transaction, so the rest is saved again without it.
            refuse(left, err);
            left = left.filter(doc => !refused.has(doc));
        }
    }
    return refused;
};

const badRequest = (message) => Object.assign(new Error(message), { statusCode: 400 });

// A row with no usable Timezone or Currency takes the browser's zone and the user's preferred currency.
const importFallbacks = async (userId, userTimezone) => {
    // moment.tz accepts an unknown zone name and silently ignores it, so the string must be checked here.
    if (userTimezone !== undefined && !moment.tz.zone(userTimezone)) throw badRequest('Invalid userTimezone');
    const prefs = await Preference.findOne({ user: userId }).lean();
    return {
        fallbackTz: validTz(userTimezone),
        fallbackCurrency: (prefs?.currency || 'IDR').toLowerCase(),
        storedCategories: new Set(await Category.distinct('name', { user: userId })),
    };
};

// A file with columns the user picks: a row without a category takes the one used before with that description.
const pickedFallbacks = async (userId, fallbacks) => {
    const past = (await Promise.all(['income', 'expense'].map(type => pastDescriptions(userId, type)))).flat();
    return {
        ...fallbacks,
        pastCategories: new Map(past.filter(({ category }) => fallbacks.storedCategories.has(category))
            .map(({ type, description, category }) => [`${type}|${description.trim().toLowerCase()}`, category])),
    };
};

const parseJsonField = (text) => {
    try {
        return JSON.parse(text);
    } catch {
        throw badRequest('Invalid columns');
    }
};

const openTable = (file) => {
    const table = findTable(file.buffer);
    if (!table) throw refuseFile(file, 'does not look like a table with columns.');
    if (table.names.length > MAX_COLUMNS) throw refuseFile(file, `has more than ${MAX_COLUMNS} columns.`);
    return table;
};

const planFile = async (file, table, picked, fallbacks) => {
    const columns = checkColumns(picked, table.names.length);
    if (!columns) throw badRequest('Invalid columns');
    return planColumns(() => readCsvRows(file, table), columns, table, fallbacks);
};

const PREVIEW_ROWS = 5;
const PREVIEW_ERRORS = 3;
const USUAL_INCOME_CATEGORY = 'other income';

// Reads a file the way importCsv would and saves nothing.
const previewCsv = async (req, res, next) => {
    try {
        const { file } = req;
        if (!file) throw badRequest('No CSV file uploaded');
        const fallbacks = await pickedFallbacks(req.user.id, await importFallbacks(req.user.id, req.body.userTimezone));
        const table = openTable(file);
        const picked = req.body.columns === undefined
            ? { ...guessColumns(table), incomeCategory: fallbacks.storedCategories.has(USUAL_INCOME_CATEGORY) ? USUAL_INCOME_CATEGORY : null }
            : parseJsonField(req.body.columns);
        const plan = await planFile(file, table, picked, fallbacks);

        const result = { ready: 0, failed: 0, rows: [], errors: [], income: { count: 0, totals: {} }, expense: { count: 0, totals: {} } };
        if (plan.missing.length === 0) {
            for await (const { row, rowNum } of readCsvRows(file, table)) {
                const entry = readPlannedRow(row, rowNum, plan, fallbacks);
                if (entry.error) {
                    result.failed++;
                    if (result.errors.length < PREVIEW_ERRORS) result.errors.push(`Row ${entry.rowNum}: ${entry.error}`);
                    continue;
                }
                const { type, day, description, amount, currency, category } = entry;
                const side = result[type];
                // Past the first few, only the first of each type, so both directions can be checked.
                if (result.rows.length < PREVIEW_ROWS || side.count === 0) result.rows.push({ rowNum, type, day, description, amount, currency, category });
                result.ready++;
                side.count++;
                side.totals[currency] = toCents((side.totals[currency] || 0) + amount);
            }
        }

        const { columns, questions, missing, needsCategory } = plan;
        const categories = needsCategory
            ? await Category.find({ user: req.user.id }).select('name type -_id').sort({ name: 1 }).lean()
            : [];
        res.status(200).json(BaseResponseDTO.success('CSV preview', {
            names: table.names,
            sample: table.sample.slice(0, 3).map(cells => cells.map(cell => cell.slice(0, 80))),
            columns, questions, missing, needsCategory, categories, ...result,
        }));
    } catch (error) {
        if (error.statusCode === 400) return res.status(400).json(BaseResponseDTO.error(error.message));
        fail(res, error);
    }
};

// shortcut: held in this process, move it to the database if a second backend instance is ever added.
const importsRunning = new Set();

const importCsv = async (req, res, next) => {
    const user = req.user;
    // A retry sent while the first import still runs would not see the rows it has yet to save.
    if (importsRunning.has(user.id)) {
        return res.status(409).json(BaseResponseDTO.error('An import is already running. Wait for it to finish, then check your transactions.'));
    }
    importsRunning.add(user.id);

    try {
        const files = req.files;
        if (!files || files.length === 0) {
            return res.status(400).json(BaseResponseDTO.error('No CSV files uploaded'));
        }

        const balanceExists = await Balance.exists({ user: user.id });
        if (!balanceExists) {
            return res.status(404).json(BaseResponseDTO.error('User balance not found'));
        }

        const fallbacks = await importFallbacks(user.id, req.body.userTimezone);
        // One entry per file: the columns the user picked, or null for a file with the app's own names.
        const picks = req.body.columns === undefined ? files.map(() => null) : parseJsonField(req.body.columns);
        if (!Array.isArray(picks) || picks.length !== files.length) throw badRequest('Invalid columns');
        const pickedOptions = picks.some(Boolean) && await pickedFallbacks(user.id, fallbacks);
        // Track which yearMonths were affected so we can refresh their snapshots
        const affectedMonths = new Map(); // 'YYYY-MM' -> tz used for that month

        const fileResults = [];
        // Real files reuse a handful of category names across thousands of rows, so each is upserted once.
        const knownCategories = new Set();

        const ensureCategory = async ({ category, type }) => {
            if (knownCategories.has(category)) return;
            try {
                await Category.findOneAndUpdate(
                    { user: user.id, name: category },
                    { $setOnInsert: { user: user.id, name: category, type } },
                    { upsert: true }
                );
            } catch (e) {
                // 11000: a parallel request created it first.
                if (e.code !== 11000) throw e;
            }
            knownCategories.add(category);
        };

        const toDoc = async (row) => {
            const doc = new Transaction({
                user: user.id,
                description: row.description,
                amount: row.amount,
                category: row.category,
                type: row.type,
                currency: row.currency,
                time: row.time,
                transaction_timezone: row.timezone,
            });
            await doc.validate();
            await ensureCategory(row);
            return doc;
        };

        // Reports in file order, so counts and errors read as if rows were saved one by one.
        const importBatch = async (rows, inLedger, keyOf, results) => {
            for (const row of rows) {
                if (row.error) continue;
                const key = keyOf(row, row.timezone);
                const held = inLedger.get(key) || 0;
                if (held > 0) {
                    inLedger.set(key, held - 1);
                    row.skipped = true;
                    continue;
                }
                try {
                    row.doc = await toDoc(row);
                } catch (rowErr) {
                    if (rowErr.name === 'ValidationError') {
                        row.error = rowErr.message;
                    } else {
                        logger.error(`Import CSV: user ${user.id}, row ${row.rowNum}: ${rowErr.message}`);
                        row.error = SAVE_FAILED;
                    }
                }
            }

            const refused = await saveBatch(user.id, rows.filter(row => row.doc).map(row => row.doc));
            for (const row of rows) {
                if (row.skipped) {
                    results.skipped++;
                } else if (row.error || refused.has(row.doc)) {
                    results.failed++;
                    pushError(results, `Row ${row.rowNum}: ${row.error ?? SAVE_FAILED}`);
                } else {
                    results.success++;
                    if (!affectedMonths.has(row.ym)) affectedMonths.set(row.ym, row.timezone);
                }
            }
        };

        try {
            // Read once without keeping anything, so a file that is refused leaves the others unsaved too.
            const sources = [];
            for (const [i, file] of files.entries()) {
                if (picks[i] === null) {
                    for await (const _row of readCsvRows(file));
                    sources.push({ file, readRow: (row, rowNum) => readImportRow(row, rowNum, fallbacks) });
                    continue;
                }
                const table = openTable(file);
                const plan = await planFile(file, table, picks[i], fallbacks);
                if (plan.missing.length > 0) throw refuseFile(file, 'still needs some choices about its columns.');
                sources.push({ file, table, readRow: (row, rowNum) => readPlannedRow(row, rowNum, plan, pickedOptions) });
            }

            for (const { file, table, readRow } of sources) {
                const rows = [];
                for await (const { row, rowNum } of readCsvRows(file, table)) {
                    // Reading dates is slow, so other requests get a turn between batches.
                    if (rows.length % IMPORT_CHUNK_SIZE === 0) await new Promise(resolve => setImmediate(resolve));
                    try {
                        rows.push(readRow(row, rowNum));
                    } catch (rowErr) {
                        rows.push({ rowNum, error: rowErr.message });
                    }
                }
                const results = { filename: file.originalname, total: rows.length, success: 0, skipped: 0, failed: 0, errors: [], errorsOmitted: 0 };

                const keyOf = table ? bankEntryKey : entryKey;
                // Zones are up to 26 hours apart.
                const inLedger = await countLedgerEntries(user.id, rows, keyOf, table ? 2 * DAY_MS : 0);
                while (rows.length > 0) await importBatch(rows.splice(0, IMPORT_CHUNK_SIZE), inLedger, keyOf, results);
                fileResults.push(results);
            }
        } finally {
            // Also after a failure part way: the batches saved before it are in the ledger.
            if (affectedMonths.size > 0) {
                cache.invalidateUser(user.id);
                // Refresh snapshots and invalidate ML cache for every affected month (fire-and-forget)
                // Sequential so only one month of rows is in memory at a time.
                track((async () => {
                    for (const [ym, tz] of affectedMonths) await refreshSnapshot(user.id, ym, tz);
                })());
                for (const [ym, tz] of affectedMonths) {
                    track(invalidateMLInsight(user.id, ym, tz));
                }
                track(User.findByIdAndUpdate(user.id, { lastActivityAt: new Date(), lastActivityType: 'Imported CSV' }).catch(() => {}));
            }
        }

        const sum = (field) => fileResults.reduce((total, file) => total + file[field], 0);
        const totals = { totalSuccess: sum('success'), totalSkipped: sum('skipped'), totalFailed: sum('failed') };
        logger.info(`Import CSV: user ${user.id}, ${totals.totalSuccess} imported, ${totals.totalSkipped} skipped, ${totals.totalFailed} failed across ${files.length} file(s)`);
        res.status(200).json(BaseResponseDTO.success('CSV import completed', { files: fileResults, ...totals }));

    } catch (error) {
        if (error.statusCode === 400) return res.status(400).json(BaseResponseDTO.error(error.message));
        fail(res, error);
    } finally {
        importsRunning.delete(user.id);
    }
};

module.exports = {
    addTransaction,
    getUserTransaction,
    seedCategory,
    getCategory,
    getSuggestedCategories,
    getPastDescriptions,
    getByDate,
    getByTimeRange,
    deleteTransaction,
    patchTransaction,
    getRecommendation,
    importCsv,
    previewCsv,
};
