const AiUsage = require('../models/aiUsage.model');
const User = require('../models/user.model');
const { AI_DAILY_NEURONS, AI_USER_DAILY_LIMIT } = require('../config/keys');

const ATTEMPTS_PER_REQUEST = 3;
const KEEP_MS = 3 * 24 * 60 * 60 * 1000;

const today = () => new Date().toISOString().slice(0, 10);

// The limit sits in the filter, so a full row does not match and the insert hits the unique index.
const take = async (filter, amounts) => {
    const change = { $inc: amounts, $setOnInsert: { expiresAt: new Date(Date.now() + KEEP_MS) } };
    try {
        await AiUsage.updateOne(filter, change, { upsert: true });
        return true;
    } catch (error) {
        if (error.code !== 11000) throw error;
        // Also happens when two first requests insert the same row together.
        return (await AiUsage.updateOne(filter, change)).matchedCount === 1;
    }
};

// aiUnlimited is set by hand in the database and never through the API. The app-wide amount still applies.
const isUnlimited = async (userId) => Boolean((await User.findById(userId).select('aiUnlimited').lean())?.aiUnlimited);

// `neurons` is the most this request can cost, so requests running together cannot pass the daily amount.
// Returns { refused: 'user' | 'app' } or a ticket for settle() and refund().
const reserve = async (userId, neurons) => {
    const day = today();
    const limited = !(await isUnlimited(userId));
    if (limited && !(await take(
        { user: userId, day, requests: { $lt: AI_USER_DAILY_LIMIT }, attempts: { $lt: AI_USER_DAILY_LIMIT * ATTEMPTS_PER_REQUEST } },
        { requests: 1, attempts: 1 },
    ))) return { refused: 'user' };

    const ticket = { day, limited, reserved: neurons };
    if (!(await take({ user: null, day, neurons: { $lte: AI_DAILY_NEURONS - neurons } }, { neurons }))) {
        await refund(userId, ticket, { attempts: -1 });
        return { refused: 'app' };
    }
    return ticket;
};

const settle = ({ day, reserved }, neurons) =>
    AiUsage.updateOne({ user: null, day }, { $inc: { neurons: neurons - reserved } });

// The reserved neurons stay spent: a request that timed out may still have been charged.
const refund = async (userId, { day, limited }, more = {}) => {
    if (limited) await AiUsage.updateOne({ user: userId, day, requests: { $gt: 0 } }, { $inc: { requests: -1, ...more } });
};

const usageOf = async (userId) => {
    if (await isUnlimited(userId)) return { limit: null, left: null };
    const row = await AiUsage.findOne({ user: userId, day: today() }).lean();
    const left = Math.min(
        AI_USER_DAILY_LIMIT - (row?.requests || 0),
        AI_USER_DAILY_LIMIT * ATTEMPTS_PER_REQUEST - (row?.attempts || 0),
    );
    return { limit: AI_USER_DAILY_LIMIT, left: Math.max(left, 0) };
};

module.exports = { reserve, settle, refund, usageOf };
