const moment = require('moment-timezone');
const Category = require('../models/category.model');
const Transaction = require('../models/transaction.model');
const Preference = require('../models/preference.model');
const CategoryBreakdown = require('../models/categoryBreakdown.model');
const { isAiConfigured, askAi, maxNeurons, AI_TIMEOUT_MS } = require('../services/ai/client');
const { MAX_TEXTS, buildBreakdown, buildRequest, readAnswer, textKey, cleanGroupName } = require('../services/ai/breakdown');
const { reserve, settle, refund, usageOf } = require('../helpers/aiUsage');
const { track } = require('../helpers/backgroundJobs');
const { fail, reportError } = require('../helpers/requestErrors');
const validTz = require('../helpers/validTz');
const { BaseResponseDTO } = require('../dtos/base.dto');

// Fewer than this and the plain list already says it all.
const MIN_TEXTS = 4;
// A restart loses the background job, so a longer wait counts as failed.
const STALE_MS = AI_TIMEOUT_MS + 15_000;

const REFUSED = {
    user: 'You have used all of today\'s AI requests. They come back tomorrow.',
    app: 'The app has used all of today\'s AI requests. They come back tomorrow.',
};

const refuse = (res, status, message, code) => res.status(status).json({ ...BaseResponseDTO.error(message), code });

const isAiEnabled = async (userId) =>
    Boolean((await Preference.findOne({ user: userId }).select('aiEnabled').lean())?.aiEnabled);

const getAiStatus = async (req, res) => {
    try {
        const available = isAiConfigured();
        const [enabled, usage] = await Promise.all([isAiEnabled(req.user.id), usageOf(req.user.id)]);
        res.status(200).json(BaseResponseDTO.success('AI status', { available, enabled, ...usage }));
    } catch (error) {
        return fail(res, error);
    }
};

// Answers the request itself and returns null when it cannot go on. Never 403: the frontend reads that as signed out.
const readTarget = async (req, res, { category, month, tz }) => {
    if (!isAiConfigured()) return refuse(res, 503, 'AI is not available', 'AI_UNAVAILABLE') && null;
    if (!(await isAiEnabled(req.user.id))) return refuse(res, 409, 'Turn on AI in Settings first', 'AI_OFF') && null;
    if (typeof category !== 'string' || !category || typeof month !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
        return refuse(res, 400, 'A category and a month (YYYY-MM) are required', 'INVALID') && null;
    }
    const found = await Category.findOne({ user: req.user.id, name: category.toLowerCase() }).select('name').lean();
    if (!found) return refuse(res, 404, 'Category not found', 'NOT_FOUND') && null;

    const start = moment.tz(month, 'YYYY-MM', validTz(tz));
    const [entries, saved] = await Promise.all([
        Transaction.find({
            user: req.user.id, type: 'expense', category,
            time: { $gte: start.toDate(), $lte: start.clone().endOf('month').toDate() },
        }).select('description amount').lean(),
        CategoryBreakdown.findOne({ user: req.user.id, category: found._id }).lean(),
    ]);
    return { category: found, entries, saved };
};

const statusOf = (saved) => {
    if (saved?.status === 'pending' && Date.now() - saved.startedAt > STALE_MS) return 'failed';
    return saved?.status || 'idle';
};

const answer = async (req, res, { entries, saved }, code = 200) => {
    const breakdown = buildBreakdown(entries, saved?.labels || []);
    const texts = breakdown.unsorted.entries.length;
    res.status(code).json(BaseResponseDTO.success('Category breakdown', {
        status: statusOf(saved),
        ...breakdown,
        canSort: texts > 0 && (breakdown.groups.length > 0 || texts >= MIN_TEXTS),
        ...(await usageOf(req.user.id)),
    }));
};

const getBreakdown = async (req, res) => {
    try {
        const target = await readTarget(req, res, req.query);
        if (target) await answer(req, res, target);
    } catch (error) {
        return fail(res, error);
    }
};

const sortInBackground = async (userId, { category, request, texts, known, startedAt, ticket }) => {
    // startedAt in the filter: a run that was given up on must not overwrite the one after it.
    const run = { user: userId, category: category._id, startedAt };
    try {
        const { content, neurons } = await askAi(request);
        if (neurons !== null) await settle(ticket, neurons);
        const labels = readAnswer(content, texts.map(t => t.key), known);
        // Only descriptions without a group: the user may have moved one while this ran.
        const added = { $filter: { input: { $literal: labels }, cond: { $not: [{ $in: ['$$this.key', '$labels.key'] }] } } };
        await CategoryBreakdown.updateOne(run, [{ $set: {
            status: 'idle',
            expiresAt: CategoryBreakdown.nextExpiry(),
            labels: { $slice: [{ $concatArrays: ['$labels', added] }, -CategoryBreakdown.MAX_LABELS] },
        } }], { updatePipeline: true });
    } catch (error) {
        reportError(error, 'AI category breakdown', userId);
        await Promise.all([
            refund(userId, ticket),
            CategoryBreakdown.updateOne(run, { $set: { status: 'failed' } }),
        ]);
    }
};

const claim = async (userId, categoryId) => {
    const startedAt = new Date();
    try {
        return await CategoryBreakdown.findOneAndUpdate(
            { user: userId, category: categoryId, $or: [{ status: { $ne: 'pending' } }, { startedAt: { $lt: new Date(startedAt - STALE_MS) } }] },
            { $set: { status: 'pending', startedAt, expiresAt: CategoryBreakdown.nextExpiry() } },
            { upsert: true, returnDocument: 'after' },
        ).lean();
    } catch (error) {
        // Another request holds the claim.
        if (error.code === 11000) return null;
        throw error;
    }
};

const startBreakdown = async (req, res) => {
    try {
        const userId = req.user.id;
        const target = await readTarget(req, res, req.body || {});
        if (!target) return;

        const { groups, unsorted } = buildBreakdown(target.entries, target.saved?.labels || []);
        const texts = unsorted.entries.filter(t => t.key).slice(0, MAX_TEXTS)
            // Highest total first would tell the order of spending.
            .sort((a, b) => (a.key < b.key ? -1 : 1));
        if (!texts.length || (!groups.length && texts.length < MIN_TEXTS)) return await answer(req, res, target);

        const saved = await claim(userId, target.category._id);
        if (!saved) return await answer(req, res, { ...target, saved: { ...target.saved, status: 'pending', startedAt: new Date() } }, 202);

        const known = [...new Set((saved.labels || []).map(l => l.group))];
        const request = buildRequest(target.category.name, texts.map(t => t.text), known);
        const ticket = await reserve(userId, maxNeurons(request));
        if (ticket.refused) {
            await CategoryBreakdown.updateOne({ _id: saved._id, startedAt: saved.startedAt }, { $set: { status: 'idle' } });
            return refuse(res, 429, REFUSED[ticket.refused], 'AI_LIMIT');
        }

        // Turned off since the first check.
        if (!(await isAiEnabled(userId))) {
            await Promise.all([settle(ticket, 0), refund(userId, ticket), CategoryBreakdown.deleteOne({ _id: saved._id })]);
            return refuse(res, 409, 'Turn on AI in Settings first', 'AI_OFF');
        }

        track(sortInBackground(userId, { category: target.category, request, texts, known, startedAt: saved.startedAt, ticket })
            .catch(error => reportError(error, 'AI category breakdown', userId)));
        await answer(req, res, { ...target, saved }, 202);
    } catch (error) {
        return fail(res, error);
    }
};

// The user's own choice. A description with a group is never sent again, so it stays.
const moveEntry = async (req, res) => {
    try {
        const target = await readTarget(req, res, req.body || {});
        if (!target) return;
        const key = typeof req.body.key === 'string' ? req.body.key : '';
        const group = cleanGroupName(req.body.group);
        if (!group || !key || !target.saved || !target.entries.some(e => textKey(e.description) === key)) {
            return refuse(res, 400, 'Choose an entry and a group', 'INVALID');
        }
        const where = { user: req.user.id, category: target.category._id };
        const changed = await CategoryBreakdown.updateOne({ ...where, 'labels.key': key }, { $set: { 'labels.$.group': group } });
        if (!changed.matchedCount) {
            await CategoryBreakdown.updateOne({ ...where, 'labels.key': { $ne: key } },
                { $push: { labels: { $each: [{ key, group }], $slice: -CategoryBreakdown.MAX_LABELS } } });
        }
        await answer(req, res, { ...target, saved: await CategoryBreakdown.findOne(where).lean() });
    } catch (error) {
        return fail(res, error);
    }
};

module.exports = { getAiStatus, getBreakdown, startBreakdown, moveEntry };
