const moment = require('moment-timezone');
const mongoose = require('mongoose');
const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Returns tz if it's a valid IANA timezone, otherwise 'UTC'
const validTz = (tz) => (tz && moment.tz.zone(tz)) ? tz : 'UTC';
const { Readable } = require('stream');
const csv = require('csv-parser');
const Balance = require('../models/balance.model');
const Transaction = require('../models/transaction.model');
const Category = require('../models/category.model');
const User = require('../models/user.model');
const logger = require("../helpers/logger");
const cache = require('../helpers/cache');
const { refreshSnapshot, applySnapshotDelta } = require('../helpers/snapshot');
const Snapshot = require('../models/snapshot.model');
const Preference = require('../models/preference.model');
const Budget = require('../models/budget.model');
const MLInsight = require('../models/mlinsight.model');
const { classifyCategories } = require('../helpers/categoryClassifier');
const { classifyVolatility, LUMPY_TX_PER_MONTH } = require('../helpers/spendingVolatility');
const { seasonalContext } = require('../helpers/seasonalRadar');
const { getSavingsCategoryNames } = require('../helpers/savingsCategories');
const { materialityFloor } = require('../helpers/materiality');
const { getDismissedSubjects } = require('../helpers/insightDismissals');
const { seedDefaultCategories, DEFAULT_UTILITY_CATEGORY_NAMES } = require('../helpers/seedDefaultCategories');
const { track } = require('../helpers/backgroundJobs');
const nativeMl = require('../services/ml');
const nativeMlRecurring = require('../services/ml/recurring');
const { topMerchants } = require('../services/ml/merchants');
const NetWorthSnapshot = require('../models/netWorthSnapshot.model');
const NetWorth = require('../models/netWorth.model');
const { buildRecap } = require('../services/ml/recap');
const { computeRunway } = require('../services/ml/runway');
const { computeHealth } = require('./gamification');

// Fire-and-forget: drop the cached insight for the mutated month, and — when that month is inside
// the 6-month window the anomaly baselines are built from — the current month too.
// Anomaly means/stddevs are computed across 6 months, so editing a prior-month
// expense changes the current month's verdicts even though its own doc is untouched.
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
/**
 * Runs `fn(session)` inside a MongoDB multi-document transaction.
 * If sessions are unavailable (standalone MongoDB — e.g. local dev without a
 * replica set), falls back to `fn(null)` so the $inc-based balance update
 * still executes atomically at the document level.
 *
 * Error handling: business-logic errors thrown inside fn() should be tagged
 * with `err.statusCode` so callers can distinguish them from system errors.
 */
const withOptionalTransaction = async (fn) => {
    let session = null;
    try {
        session = await mongoose.startSession();
        let result;
        await session.withTransaction(async () => { result = await fn(session); });
        return result;
    } catch (err) {
        // Code 20 = "Transaction numbers are only allowed on a replica set member or mongos"
        // Thrown when MongoDB is running as standalone (common in local dev)
        if (err.code === 20 || /transaction|session/i.test(err.message || '')) {
            logger.warn(`MongoDB sessions unavailable — falling back to non-transactional write: ${err.message}`);
            return fn(null);
        }
        throw err;
    } finally {
        if (session) await session.endSession().catch(() => {});
    }
};

const path = require('path');
const fs = require('fs');
const {
    MAX_DESCRIPTION_LENGTH,
    MAX_CATEGORY_LENGTH,
    AddTransactionRequestDTO,
    AddTransactionResponseDTO,
    GetTransactionsResponseDTO,
    TransactionSummaryResponseDTO,
    RecommendationResponseDTO,
    CategoryResponseDTO,
    GetByDateResponseDTO,
    DeleteTransactionResponseDTO,
    SeedCategoryResponseDTO,
    MerchantsResponseDTO,
    BaseResponseDTO
} = require('../dtos/transaction.dto');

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

        // Find or create the category scoped to this user
        const nameLower = (transactionDTO.category || '').trim().toLowerCase();
        if (!nameLower) {
            return res.status(400).json(BaseResponseDTO.error('Category is required'));
        }
        let category;
        try {
            category = await Category.findOneAndUpdate(
                { user: user.id, name: nameLower },
                { $setOnInsert: { user: user.id, name: nameLower, type: transactionDTO.type } },
                { upsert: true, new: true }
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
        if (category.group === 'other' || !category.group) {
            track(classifyCategories([nameLower], user.id).then(results => {
                const r = results[nameLower];
                if (r && r.group && r.group !== 'other') {
                    return Category.updateOne(
                        { _id: category._id },
                        { $set: { group: r.group, groupConfidence: r.confidence } }
                    ).catch(() => {});
                }
            }).catch(() => {}));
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
                    { ...(session ? { session } : {}), new: true }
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
        logger.error(`Add transaction ${req.user?.id} error: ${error.message}`);
        res.status(500).json(BaseResponseDTO.error('Internal server error'));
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

        if (month) {
            const startDate = moment.tz(month, 'YYYY-MM', userTz).startOf('month').toDate();
            const endDate   = moment.tz(month, 'YYYY-MM', userTz).endOf('month').toDate();
            filter.time = { $gte: startDate, $lte: endDate };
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
        if (month) monthFilter.time = filter.time;

        const [total, transactions, balance, monthTotals, prefs, budgetDoc] = await Promise.all([
            Transaction.countDocuments(filter),
            Transaction.find(filter)
                .sort({ [sortBy]: order })
                .skip((page - 1) * limit)
                .limit(limit)
                .exec(),
            Balance.findOne({ user: req.user.id }).exec(),
            Transaction.aggregate([
                { $match: monthFilter },
                { $group: { _id: '$type', total: { $sum: '$amount' } } }
            ]),
            Preference.findOne({ user: req.user.id }).select('monthlyBudget').lean(),
            month
                ? Budget.findOne({ user: req.user.id, yearMonth: month }).select('amount').lean()
                : Promise.resolve(null),
        ]);

        if (!balance) {
            return res.status(404).json(BaseResponseDTO.error('User balance not found'));
        }

        const monthlyIncome  = monthTotals.find(r => r._id === 'income')?.total  ?? 0;
        const monthlyExpense = monthTotals.find(r => r._id === 'expense')?.total ?? 0;
        // Per-month budget takes priority; fall back to the global preference default
        const monthlyBudget = budgetDoc?.amount ?? prefs?.monthlyBudget ?? 0;

        const totalPages = Math.ceil(total / limit) || 1;
        const responseDTO = new GetTransactionsResponseDTO(transactions, balance, { total, page, totalPages, limit });
        responseDTO.monthlyIncome  = monthlyIncome;
        responseDTO.monthlyExpense = monthlyExpense;
        responseDTO.monthlyBudget  = monthlyBudget;
        logger.info(`Get user transaction Response: ${req.user.id} retrieved`);
        res.status(200).json(BaseResponseDTO.success('User transactions retrieved', responseDTO));

    } catch (error) {
        logger.error(`Get user transaction error: ${error.message}`);
        res.status(500).json(BaseResponseDTO.error('Internal server error'));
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
        logger.error(`Get by date error: ${error.message}`);
        res.status(500).json(BaseResponseDTO.error('Internal server error'));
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
        logger.error(`Get by time range error: ${error.message}`);
        res.status(500).json(BaseResponseDTO.error('Internal server error'));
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
                    { ...(session ? { session } : {}), new: true }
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
        logger.error(`Delete transaction error: ${error.message}`);
        res.status(500).json(BaseResponseDTO.error('Internal server error'));
    }
}

const patchTransaction = async (req, res) => {
    try {
        const { id } = req.params;
        const { description, category, amount, time, transaction_timezone } = req.body;

        if (description === undefined && category === undefined && amount === undefined && time === undefined) {
            return res.status(400).json(BaseResponseDTO.error('Provide description, category, amount or time to update'));
        }

        // Read the current doc first: amount and time edits need the old values to
        // compute the balance delta and to know which month snapshots to refresh.
        const existing = await Transaction.findOne({ _id: id, user: req.user.id }).lean();
        if (!existing) {
            return res.status(404).json(BaseResponseDTO.error('Transaction not found'));
        }

        const update = {};
        if (description !== undefined) {
            if (typeof description !== 'string' || !description.trim()) {
                return res.status(400).json(BaseResponseDTO.error('description must be a non-empty string'));
            }
            // findOneAndUpdate skips schema validators, so the cap has to be checked here too.
            if (description.trim().length > MAX_DESCRIPTION_LENGTH) {
                return res.status(400).json(BaseResponseDTO.error(`description must be ${MAX_DESCRIPTION_LENGTH} characters or fewer`));
            }
            update.description = description.trim();
        }
        if (category !== undefined) {
            if (typeof category !== 'string' || !category.trim()) {
                return res.status(400).json(BaseResponseDTO.error('category must be a non-empty string'));
            }
            if (category.trim().length > MAX_CATEGORY_LENGTH) {
                return res.status(400).json(BaseResponseDTO.error(`category must be ${MAX_CATEGORY_LENGTH} characters or fewer`));
            }
            const catExists = await Category.findOne({ user: req.user.id, name: { $regex: new RegExp(`^${escapeRegex(category.trim())}$`, 'i') } }).lean();
            if (!catExists) {
                return res.status(400).json(BaseResponseDTO.error(`Category "${category}" not found`));
            }
            update.category = category.trim().toLowerCase();
        }

        let balanceDelta = 0;
        if (amount !== undefined) {
            const nextAmount = Number(amount);
            if (!Number.isFinite(nextAmount) || nextAmount <= 0) {
                return res.status(400).json(BaseResponseDTO.error('amount must be a positive number'));
            }
            update.amount = nextAmount;
            // Income adds to the balance, expense subtracts — so the correction is
            // the signed difference between the new and old amount.
            const sign = existing.type === 'income' ? 1 : -1;
            balanceDelta = sign * (nextAmount - Number(existing.amount));
        }

        const nextTz = transaction_timezone || existing.transaction_timezone || 'UTC';
        if (time !== undefined) {
            if (transaction_timezone !== undefined && !moment.tz.zone(nextTz)) {
                return res.status(400).json(BaseResponseDTO.error('Invalid transaction_timezone'));
            }
            const parsed = parseTransactionTime(time, nextTz);
            if (!parsed) {
                return res.status(400).json(BaseResponseDTO.error('Invalid time format'));
            }
            update.time = parsed.toDate();
            if (transaction_timezone !== undefined) update.transaction_timezone = nextTz;
        }

        // Amount edits move the balance, so the doc update and the $inc must land
        // together — same atomicity rule as addTransaction/deleteTransaction.
        let txn;
        if (balanceDelta !== 0) {
            ({ txn } = await withOptionalTransaction(async (session) => {
                const updated = await Transaction.findOneAndUpdate(
                    { _id: id, user: req.user.id },
                    { $set: update },
                    { ...(session ? { session } : {}), new: true }
                ).lean();
                if (!updated) throw Object.assign(new Error('Transaction not found'), { statusCode: 404 });
                const bal = await Balance.findOneAndUpdate(
                    { user: req.user.id },
                    { $inc: { amount: balanceDelta } },
                    { ...(session ? { session } : {}), new: true }
                );
                if (!bal) throw Object.assign(new Error('User balance not found'), { statusCode: 404 });
                return { txn: updated };
            }));
        } else {
            txn = await Transaction.findOneAndUpdate(
                { _id: id, user: req.user.id },
                { $set: update },
                { new: true }
            ).lean();
            if (!txn) {
                return res.status(404).json(BaseResponseDTO.error('Transaction not found'));
            }
        }

        // A patch can change the category, the amount, or move the transaction into
        // another month — all of which invalidate the cached analytics and both the
        // old and new month's snapshot.
        cache.invalidateUser(req.user.id);
        const oldTz        = existing.transaction_timezone || 'UTC';
        const oldYearMonth = moment(existing.time).tz(oldTz).format('YYYY-MM');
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
        logger.error(`Patch transaction error: ${e.message}`);
        res.status(500).json(BaseResponseDTO.error('Failed to update transaction', e.message));
    }
};

const getExpense = async (req, res, next) => {
    try {
        const expenses = await Transaction.find({
            user: req.user.id,
            type: 'expense'
        }).exec();

        const sum = expenses.reduce((total, curVal) => total + curVal.amount, 0);
        const responseDTO = new GetTransactionsResponseDTO(expenses, null);
        res.status(200).json(BaseResponseDTO.success('Total expense retrieved', { totalExpense: sum, transactions: responseDTO.transactions }));
    } catch (error) {
        logger.error(`Get expense error: ${error.message}`);
        res.status(500).json(BaseResponseDTO.error('Internal server error'));
    }
}

const getRecommendation = async (req, res, next) => {
    try {
        const monthlyBudget = Number(req.params.monthly);
        const desiredSpend = Number(req.params.spend);

        if (!monthlyBudget || monthlyBudget <= 0) {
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
        const projectedTotal = Math.round(actualSpend + dailyBurnRate * daysRemaining);
        const budgetRemaining = Math.round(monthlyBudget - projectedTotal);
        const fitsBudget = budgetRemaining >= desiredSpend;

        // A net worth cash row is seeded from Balance, so the two are alternatives and never summed.
        const assets = netWorth?.assets || [];
        const cashRows = assets.filter(a => a.type === 'cash');
        const cashOnHand = cashRows.length
            ? cashRows.reduce((sum, a) => sum + (a.amount || 0), 0)
            : Math.max(Math.round(balanceDoc?.amount ?? 0), 0);
        // Property, vehicle and receivable rows stay out: none turns into money on the timescale of a purchase decision.
        const investments = assets
            .filter(a => a.type === 'investment')
            .reduce((sum, a) => sum + (a.amount || 0), 0);
        const emergencyFund = assets
            .filter(a => a.type === 'emergency_fund')
            .reduce((sum, a) => sum + (a.amount || 0), 0);

        const coveredByCash = desiredSpend <= cashOnHand;
        const coveredByInvestments = !coveredByCash && desiredSpend <= cashOnHand + investments;
        const coveredWithEmergency = !coveredByCash && !coveredByInvestments
            && desiredSpend <= cashOnHand + investments + emergencyFund;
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
            investments,
            emergencyFund,
            knowsBalances,
            projectionConfidence,
        });

        res.status(200).json(BaseResponseDTO.success('Budget recommendation', responseDTO));

    } catch (error) {
        logger.error(`Get recommendation error: ${error.message}`);
        res.status(500).json(BaseResponseDTO.error('Internal server error'));
    }
}

const seedCategory = async (req, res, next) => {
    try {
        logger.info("Seed category");
        const categories = await seedDefaultCategories(req.user.id);
        const responseDTO = new SeedCategoryResponseDTO(categories);
        res.status(200).json(BaseResponseDTO.success('Categories seeded successfully', responseDTO));
    } catch (error) {
        logger.error("Seed category error", error);
        res.status(500).json(BaseResponseDTO.error('Internal server error'));
    }
}

const RECENT_WINDOW_DAYS = 90;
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
        logger.error(`Error fetching categories: ${error.message}`);
        res.status(500).json(BaseResponseDTO.error('Internal server error'));
    }
}


const getSuggestedCategories = async (req, res, next) => {
    try {
        const userId = req.user.id;
        // Client sends its local hour (0-23) so we score against the user's actual time of day
        const hour = Math.min(23, Math.max(0, parseInt(req.query.hour) || new Date().getHours()));
        // Optional type filter — suggestions are scoped to income or expense separately
        const type = ['income', 'expense'].includes(req.query.type) ? req.query.type : null;

        // Map hour → named bucket
        const bucket =
            hour >= 5  && hour < 11 ? 'morning'   :
            hour >= 11 && hour < 16 ? 'afternoon'  :
            hour >= 16 && hour < 21 ? 'evening'    : 'night';

        const matchFilter = { user: Transaction.base.Types.ObjectId.createFromHexString(userId) };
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
        logger.error(`Get suggested categories error: ${error.message}`);
        res.status(500).json(BaseResponseDTO.error('Internal server error'));
    }
}

const parseCsvBuffer = (buffer) => {
    return new Promise((resolve, reject) => {
        const rows = [];
        Readable.from(buffer.toString('utf8'))
            .pipe(csv())
            .on('data', (row) => rows.push(row))
            .on('end', () => resolve(rows))
            .on('error', reject);
    });
};

const TIME_FORMATS_IMPORT = [
    'M/D/YYYY H:mm:ss',
    'YYYY-MM-DD HH:mm:ss',
    'D/M/YYYY H:mm:ss',
    'YYYY-MM-DD',
    'M/D/YYYY',
    moment.ISO_8601,
];

const parseAmount = (str) => {
    if (typeof str === 'number') return str;
    return Number(String(str).replace(/[Rp\s,]/g, '').replace(/\./g, ''));
};

const importCsv = async (req, res, next) => {
    try {
        const files = req.files;
        if (!files || files.length === 0) {
            return res.status(400).json(BaseResponseDTO.error('No CSV files uploaded'));
        }

        const user = req.user;
        // Verify balance exists — guard only, actual update uses $inc below
        const balanceExists = await Balance.exists({ user: user.id });
        if (!balanceExists) {
            return res.status(404).json(BaseResponseDTO.error('User balance not found'));
        }

        // moment.tz accepts an unknown zone name and silently ignores it, so the string must be checked here.
        if (req.body.userTimezone !== undefined && !moment.tz.zone(req.body.userTimezone)) {
            return res.status(400).json(BaseResponseDTO.error('Invalid userTimezone'));
        }

        // Fallback timezone: user's current browser timezone (sent with the request),
        // then UTC. Used when a CSV row has no Timezone column.
        const fallbackTz = validTz(req.body.userTimezone);
        // Track which yearMonths were affected so we can refresh their snapshots
        const affectedMonths = new Map(); // 'YYYY-MM' -> tz used for that month

        const fileResults = [];
        let totalSuccess = 0;
        let totalFailed = 0;
        let balanceDelta = 0; // accumulated delta for a single atomic $inc at the end

        for (const file of files) {
            const rows = await parseCsvBuffer(file.buffer);
            const results = { filename: file.originalname, total: rows.length, success: 0, failed: 0, errors: [] };

            for (let i = 0; i < rows.length; i++) {
                const row = rows[i];
                const rowNum = i + 2; // 1-indexed + header row
                try {
                    // Flexible column name mapping
                    const description = (row['Title'] || row['Description'] || row['title'] || row['description'] || '').trim();
                    const categoryRaw = (row['Category'] || row['category'] || '').trim();
                    const amountRaw = row['Amount'] || row['amount'] || '0';
                    const typeRaw = (row['Type'] || row['type'] || '').trim().toLowerCase();
                    const timeRaw = (row['Timestamp'] || row['Date'] || row['Time'] || row['time'] || '').trim();
                    const rowTzRaw = (row['Timezone'] || row['timezone'] || '').trim();
                    // Use per-row timezone if valid, otherwise fall back to user's current timezone.
                    // Checked against moment.tz.zone directly: validTz returns 'UTC' for a bad zone, never a falsy value.
                    const timezone = (rowTzRaw && moment.tz.zone(rowTzRaw)) ? rowTzRaw : fallbackTz;

                    if (!description) {
                        results.failed++;
                        results.errors.push(`Row ${rowNum}: description is empty`);
                        continue;
                    }

                    const amount = parseAmount(amountRaw);
                    if (isNaN(amount) || amount <= 0) {
                        results.failed++;
                        results.errors.push(`Row ${rowNum}: invalid amount "${amountRaw}"`);
                        continue;
                    }

                    // Treat only 'income' as income; anything else (expense, debit, etc.) → expense
                    const type = typeRaw === 'income' ? 'income' : 'expense';

                    const categoryLower = categoryRaw.trim().toLowerCase();
                    let categoryDoc;
                    try {
                        categoryDoc = await Category.findOneAndUpdate(
                            { user: req.user.id, name: categoryLower },
                            { $setOnInsert: { user: req.user.id, name: categoryLower, type: type === 'income' ? 'income' : 'expense' } },
                            { upsert: true, new: true }
                        );
                    } catch (e) {
                        if (e.code === 11000) {
                            // Category already exists (race or stale index) — reuse it
                            categoryDoc = await Category.findOne({ user: req.user.id, name: categoryLower });
                        } else {
                            throw e;
                        }
                    }

                    let transactionTime = null;
                    for (const fmt of TIME_FORMATS_IMPORT) {
                        const t = moment.tz(timeRaw, fmt, true, timezone);
                        if (t.isValid()) { transactionTime = t; break; }
                    }
                    // fallback: lenient parse
                    if (!transactionTime) {
                        const t = moment.tz(timeRaw, timezone);
                        if (t.isValid()) transactionTime = t;
                    }
                    if (!transactionTime) {
                        results.failed++;
                        results.errors.push(`Row ${rowNum}: invalid time "${timeRaw}"`);
                        continue;
                    }

                    const newTransaction = new Transaction({
                        user: user.id,
                        description,
                        amount,
                        category: categoryDoc.name,
                        type,
                        currency: 'idr',
                        time: transactionTime.toDate(),
                        transaction_timezone: timezone,
                    });

                    // Accumulate only AFTER the row is durably saved. Adding first
                    // meant a row that failed validation still moved the balance,
                    // leaving permanent drift against the ledger.
                    await newTransaction.save();
                    balanceDelta += type === 'income' ? amount : -amount;
                    results.success++;
                    const ym = moment(transactionTime).tz(timezone).format('YYYY-MM');
                    if (!affectedMonths.has(ym)) affectedMonths.set(ym, timezone);
                } catch (rowErr) {
                    results.failed++;
                    results.errors.push(`Row ${rowNum}: ${rowErr.message}`);
                }
            }

            fileResults.push(results);
            totalSuccess += results.success;
            totalFailed += results.failed;
        }

        // Single atomic $inc replaces the in-memory accumulate + save pattern,
        // eliminating the race condition where concurrent imports could corrupt the balance.
        if (totalSuccess > 0) {
            await Balance.findOneAndUpdate({ user: user.id }, { $inc: { amount: balanceDelta } });
        }
        if (totalSuccess > 0) {
            cache.invalidateUser(user.id);
            // Refresh snapshots and invalidate ML cache for every affected month (fire-and-forget)
            for (const [ym, tz] of affectedMonths) {
                track(refreshSnapshot(user.id, ym, tz));
                track(invalidateMLInsight(user.id, ym, tz));
            }
            track(User.findByIdAndUpdate(user.id, { lastActivityAt: new Date(), lastActivityType: 'Imported CSV' }).catch(() => {}));
        }

        logger.info(`Import CSV: user ${user.id} — ${totalSuccess} imported, ${totalFailed} failed across ${files.length} file(s)`);
        res.status(200).json(BaseResponseDTO.success('CSV import completed', {
            files: fileResults,
            totalSuccess,
            totalFailed,
        }));

    } catch (error) {
        logger.error(`Import CSV error: ${error.message}`);
        res.status(500).json(BaseResponseDTO.error('Internal server error'));
    }
};

const getAnalytics = async (req, res) => {
    try {
        const userId = req.user.id;
        const year   = parseInt(req.query.year)  || new Date().getFullYear();
        const month  = req.query.month ? parseInt(req.query.month) : null; // 1-12, null = yearly view
        const userTz = validTz(req.query.tz);

        const cacheParams = `${year}:${month ?? 'all'}:${userTz}`;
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
            Transaction.find({ user: userId }).lean(),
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
        cache.set(userId, 'analytics', cacheParams, analyticsResponse);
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
        cache.set(userId, 'merchants', cacheParams, response);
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
        cache.set(req.user.id, 'anomalies', cacheParams, anomalyResponse);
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
        cache.set(req.user.id, 'explain', cacheParams, explainResponse);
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
        cache.set(req.user.id, 'recurring', cacheParams, response);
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
        cache.set(req.user.id, 'ttz', cacheParams, ttzResponse);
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
            { upsert: true, new: true }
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

    const [transactions, budgetDoc, savingsNames, categories, snapshots] = await Promise.all([
        Transaction.find({ user: userId, type: 'expense', time: { $gte: sixMonthsAgo, $lte: endOfMonth } }).lean(),
        Budget.findOne({ user: userId, yearMonth }).lean(),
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
        budget:        budgetDoc?.amount ?? null,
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
                { upsert: true, new: true },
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
    const force  = req.query.force === 'true';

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

        // Cache still fresh and not forcing — no need to rerun the analyzer
        if (!force && cached && currentCount === cached.txCountSnapshot) {
            return res.status(200).json(BaseResponseDTO.success('ML insights (already up to date)', _serveCache(cached, false)));
        }

        // Rerun analyzer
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
                { upsert: true, new: true },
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
        const cached = cache.get(userId, 'recap', cacheParams);
        if (cached) return res.status(200).json(cached);

        const [curSnap, priorSnap, nwCur, nwPrior, user, mlDoc] = await Promise.all([
            Snapshot.findOne({ user: userId, yearMonth: targetYm }).lean(),
            Snapshot.findOne({ user: userId, yearMonth: priorYm }).lean(),
            NetWorthSnapshot.findOne({ user: userId, yearMonth: targetYm }).select('netWorth').lean(),
            NetWorthSnapshot.findOne({ user: userId, yearMonth: priorYm }).select('netWorth').lean(),
            User.findById(userId).select('streakDays longestStreak').lean(),
            MLInsight.findOne({ user: userId, yearMonth: targetYm }).select('anomalyCount').lean(),
        ]);

        // Financial Health is a current-standing score, reused from gamification.
        // Non-fatal — a failure just drops that one tile.
        let health = null;
        try { health = await computeHealth(userId, userTz); } catch (e) {
            logger.warn(`Recap health compute failed for ${userId}: ${e.message}`);
        }

        const toSnapInput = (s) => s ? {
            income:  s.income  || 0,
            expense: s.expense || 0,
            txCount: s.txCount || 0,
            byCategory: (s.byCategory || []).map(c => ({ category: c.category, total: c.total, count: c.count })),
        } : null;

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
        cache.set(userId, 'recap', cacheParams, response);
        res.status(200).json(response);
    } catch (error) {
        logger.error(`Get recap error: ${error.message}`);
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
            cache.set(userId, 'yoy', cacheParams, payload);
            return res.status(200).json(payload);
        }

        // byCategory is an exact decomposition of expense, so savings-group outflow
        // comes out of it here instead of re-reading the ledger.
        const nonSavingsRows = (snap) => (snap.byCategory || []).filter((c) => !savingsNames.has(c.category));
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

        cache.set(userId, 'yoy', cacheParams, response);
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
        cache.set(userId, 'runway', cacheParams, response);
        res.status(200).json(response);
    } catch (error) {
        logger.error(`Get runway error: ${error.message}`);
        res.status(500).json(BaseResponseDTO.error('Internal server error'));
    }
};

module.exports = {
    addTransaction,
    getUserTransaction,
    seedCategory,
    getCategory,
    getSuggestedCategories,
    getByDate,
    getByTimeRange,
    getExpense,
    deleteTransaction,
    patchTransaction,
    getRecommendation,
    importCsv,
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
    getYearOverYear,
    getRunway,
};
