const mongoose = require('mongoose');
const moment = require('moment-timezone');
const Transaction = require('../models/transaction.model');
const escapeRegex = require('./escapeRegex');
const { toCents } = require('./toCents');
const { readPeriod } = require('../services/ai/question');

const MAX_ENTRIES = 50;

// From the start of a word, so "car" does not find "scarf". Any number of spaces between words.
const wordsPattern = (words) =>
    `(^|[^\\p{L}\\p{N}])(${words.map(w => escapeRegex(w).replace(/\s+/g, '\\s+')).join('|')})`;

// Savings are never part of spending, so an expense in a savings category only shows up as saving.
const matchFor = (userId, filter, categories, { from, to }) => {
    const savings = categories.filter(c => c.saving).map(c => c.name);
    let name = null;
    if (filter.categories.length) name = { $in: filter.categories };
    else if (filter.type === 'saving') name = { $in: savings };
    else if (filter.type === 'spending') name = { $nin: savings };
    return [
        { $match: {
            user: new mongoose.Types.ObjectId(String(userId)),
            type: filter.type === 'income' ? 'income' : 'expense',
            time: { $gte: from.toDate(), $lte: to.toDate() },
            ...(filter.words.length && { description: { $regex: wordsPattern(filter.words), $options: 'i' } }),
        } },
        { $set: { category: { $toLower: '$category' } } },
        ...(name ? [{ $match: { category: name } }] : []),
    ];
};

const monthsIn = ({ from, to }) => to.clone().startOf('day').add(1, 'day').diff(from, 'months', true);

const measureValue = (measure, { total, count, categories, entries }, range) => {
    if (measure === 'count') return count;
    if (!count) return null;
    if (measure === 'biggest' || measure === 'latest') return entries[0].amount;
    if (measure === 'top_category') return categories[0].total;
    if (measure === 'average_per_purchase') return toCents(total / count);
    if (measure === 'average_per_month') return toCents(total / monthsIn(range));
    return total;
};

const readRange = async (userId, filter, categories, range) => {
    const sort = filter.measure === 'latest' ? { time: -1, _id: -1 } : { amount: -1, time: -1, _id: -1 };
    const [result] = await Transaction.aggregate([
        ...matchFor(userId, filter, categories, range),
        { $facet: {
            categories: [{ $group: { _id: '$category', total: { $sum: '$amount' }, count: { $sum: 1 } } }, { $sort: { total: -1, _id: 1 } }],
            entries: [{ $sort: sort }, { $limit: MAX_ENTRIES }, { $project: { description: 1, amount: 1, category: 1, time: 1 } }],
        } },
    ]);
    const answer = {
        total: toCents(result.categories.reduce((sum, c) => sum + c.total, 0)),
        count: result.categories.reduce((sum, c) => sum + c.count, 0),
        categories: result.categories.map(c => ({ name: c._id, total: toCents(c.total), count: c.count })),
        entries: result.entries,
    };
    const period = { from: range.from.format('YYYY-MM-DD'), to: range.to.format('YYYY-MM-DD') };
    return { ...answer, value: measureValue(filter.measure, answer, range), period };
};

// Two periods are compared over the same number of days while one of them is still running.
const cutToSameLength = (a, b, today) => {
    const running = [a, b].filter(r => !r.from.isAfter(today) && r.to.isAfter(today));
    if (!running.length) return [a, b];
    const days = Math.min(...running.map(r => today.diff(r.from, 'days')));
    return [a, b].map(({ from, to }) => ({ from, to: moment.min(from.clone().add(days, 'days').endOf('day'), to) }));
};

/** Runs a filter from checkFilter() on one user's entries. Null when it has no honest answer. */
const answerFilter = async (userId, filter, categories, now) => {
    const today = now.clone().endOf('day');
    const oldest = await Transaction.findOne({ user: userId }).sort({ time: 1 }).select('time').lean();
    const firstDay = moment.min(oldest ? moment.tz(oldest.time, now.tz()) : now, now).clone().startOf('day');

    const rangeOf = (text) => {
        const { from, to } = readPeriod(text, now);
        // Months before the first entry would pull an average down.
        const start = text === 'all' || filter.measure === 'average_per_month' ? moment.max(from, firstDay) : from;
        const upToNow = filter.measure === 'average_per_month' || filter.measure === 'latest';
        return { from: start, to: upToNow ? moment.min(to, today) : to };
    };
    let main = rangeOf(filter.period);
    let other = filter.compare ? rangeOf(filter.compare) : null;

    if (filter.measure === 'average_per_month' && [main, other].some(r => r && monthsIn(r) < 1)) {
        // Part of a month is no monthly average: give the plain total, with its dates.
        if (other) return null;
        return answerFilter(userId, { ...filter, measure: 'total' }, categories, now);
    }
    if (!other) return { filter, ...(await readRange(userId, filter, categories, main)), compare: null };

    if (filter.measure !== 'average_per_month') [main, other] = cutToSameLength(main, other, today);
    const [answer, { period, value, total, count }] = await Promise.all([
        readRange(userId, filter, categories, main),
        readRange(userId, filter, categories, other),
    ]);
    return { filter, ...answer, compare: { period, value, total, count } };
};

module.exports = { answerFilter };
