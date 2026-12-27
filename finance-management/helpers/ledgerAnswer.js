const mongoose = require('mongoose');
const moment = require('moment-timezone');
const Transaction = require('../models/transaction.model');
const escapeRegex = require('./escapeRegex');
const toCents = require('./toCents').toCents;
const { readPeriod } = require('../services/ai/question');

const MAX_ENTRIES = 50;

// `categories` lists every category of the user with its type; savings are never part of spending.
const matchFor = (userId, filter, categories, { from, to }) => {
    const savings = categories.filter(c => c.type === 'saving').map(c => c.name);
    let name = null;
    if (filter.categories.length) name = { $in: filter.categories };
    else if (filter.type === 'saving') name = { $in: savings };
    else if (filter.type === 'spending') name = { $nin: savings };
    return [
        { $match: {
            user: new mongoose.Types.ObjectId(String(userId)),
            type: filter.type === 'income' ? 'income' : 'expense',
            time: { $gte: from.toDate(), $lte: to.toDate() },
            // From the start of a word, so "car" does not find "scarf".
            ...(filter.words.length && { description: { $regex: `(^|[^\\p{L}\\p{N}])(${filter.words.map(escapeRegex).join('|')})`, $options: 'i' } }),
        } },
        { $set: { category: { $toLower: '$category' } } },
        ...(name ? [{ $match: { category: name } }] : []),
    ];
};

const measureValue = (measure, { total, count, categories, entries }, { from, to }, now) => {
    if (measure === 'count') return count;
    if (!count) return null;
    if (measure === 'biggest' || measure === 'latest') return entries[0].amount;
    if (measure === 'top_category') return categories[0].total;
    if (measure === 'average_per_purchase') return toCents(total / count);
    if (measure === 'average_per_month') {
        const end = to.isAfter(now) ? now : to;
        return toCents(total / Math.max(1, end.clone().startOf('day').add(1, 'day').diff(from, 'months', true)));
    }
    return total;
};

const readRange = async (userId, filter, categories, range, now) => {
    const sort = filter.measure === 'latest' ? { time: -1, _id: -1 } : { amount: -1, time: -1, _id: -1 };
    const [result] = await Transaction.aggregate([
        ...matchFor(userId, filter, categories, range),
        { $facet: {
            categories: [{ $group: { _id: '$category', total: { $sum: '$amount' }, count: { $sum: 1 }, first: { $min: '$time' } } }, { $sort: { total: -1, _id: 1 } }],
            entries: [{ $sort: sort }, { $limit: MAX_ENTRIES }, { $project: { description: 1, amount: 1, category: 1, time: 1 } }],
        } },
    ]);
    const answer = {
        total: toCents(result.categories.reduce((sum, c) => sum + c.total, 0)),
        count: result.categories.reduce((sum, c) => sum + c.count, 0),
        categories: result.categories.map(c => ({ name: c._id, total: toCents(c.total), count: c.count })),
        entries: result.entries,
    };
    // "All" starts at the first entry found, for the dates shown and the monthly average.
    let { from } = range;
    if (filter.period === 'all' && result.categories.length) {
        from = moment.tz(Math.min(...result.categories.map(c => c.first)), now.tz()).startOf('day');
    }
    const dates = { from, to: range.to };
    return { ...answer, value: measureValue(filter.measure, answer, dates, now), period: { from: from.format('YYYY-MM-DD'), to: range.to.format('YYYY-MM-DD') } };
};

// Two periods are compared over the same number of days while one of them is still running.
const cutToSameLength = (a, b, now) => {
    const today = now.clone().endOf('day');
    const running = [a, b].filter(r => !r.from.isAfter(today) && r.to.isAfter(today));
    if (!running.length) return [a, b];
    const days = Math.min(...running.map(r => today.diff(r.from, 'days')));
    return [a, b].map(({ from, to }) => {
        const end = from.clone().add(days, 'days').endOf('day');
        return { from, to: end.isBefore(to) ? end : to };
    });
};

/** Runs a filter from checkFilter() on one user's entries. */
const answerFilter = async (userId, filter, categories, now) => {
    let main = readPeriod(filter.period, now);
    if (!filter.compare) return { filter, ...(await readRange(userId, filter, categories, main, now)), compare: null };

    let other = readPeriod(filter.compare, now);
    [main, other] = cutToSameLength(main, other, now);
    const [answer, compare] = await Promise.all([
        readRange(userId, filter, categories, main, now),
        readRange(userId, filter, categories, other, now),
    ]);
    const { period, value, total, count } = compare;
    return { filter, ...answer, compare: { period, value, total, count } };
};

module.exports = { answerFilter };
