const moment = require('moment-timezone');
const Category = require('../models/category.model');
const Preference = require('../models/preference.model');
const { isAiConfigured, askAi, maxNeurons } = require('../services/ai/client');
const { MIN_QUESTION, MAX_QUESTION, buildQuestion, readFilter, checkFilter } = require('../services/ai/question');
const { buildCategoryRequest, readCategory } = require('../services/ai/entryCategory');
const { matchCategory } = require('../services/ml/categoryWords');
const { answerFilter } = require('../helpers/ledgerAnswer');
const { reserve, settle, refund, usageOf } = require('../helpers/aiUsage');
const { fail, reportError } = require('../helpers/requestErrors');
const validTz = require('../helpers/validTz');
const { BaseResponseDTO } = require('../dtos/base.dto');
const { MAX_DESCRIPTION_LENGTH } = require('../dtos/transaction.dto');

const REFUSED = {
    user: 'You have used all of today\'s questions. They come back tomorrow.',
    app: 'The app has used all of today\'s questions. They come back tomorrow.',
};

// Never 403: the frontend reads that as signed out.
const refuse = (res, status, message, code) => res.status(status).json({ ...BaseResponseDTO.error(message), code });
const refuseOff = (res) => refuse(res, 409, 'Turn on Finan AI in Settings first', 'AI_OFF');

const isAiOn = async (userId) =>
    Boolean((await Preference.findOne({ user: userId }).select('aiQuestions').lean())?.aiQuestions);

const categoriesOf = async (userId) => {
    const rows = await Category.find({ user: userId }).select('name type group').sort({ _id: 1 }).lean();
    // Older names can hold capitals; entries are compared in lower case.
    return rows.map(({ name, type, group }) => ({ name: name.toLowerCase(), income: type === 'income', saving: group === 'savings' }));
};

const getAiStatus = async (req, res) => {
    try {
        const [enabled, usage] = await Promise.all([isAiOn(req.user.id), usageOf(req.user.id)]);
        res.status(200).json(BaseResponseDTO.success('AI status', { available: isAiConfigured(), enabled, ...usage }));
    } catch (error) {
        return fail(res, error);
    }
};

const send = async (res, userId, filter, categories, now) => {
    const answer = filter && await answerFilter(userId, filter, categories, now);
    res.status(200).json(BaseResponseDTO.success('Answer', { status: answer ? 'answered' : 'cannot', answer: answer || null, ...(await usageOf(userId)) }));
};

const ask = async (req, res) => {
    try {
        const userId = req.user.id;
        const { question, tz } = req.body || {};
        if (!isAiConfigured()) return refuse(res, 503, 'AI is not available', 'AI_UNAVAILABLE');
        if (!(await isAiOn(userId))) return refuseOff(res);
        const length = typeof question === 'string' ? question.trim().length : 0;
        if (length < MIN_QUESTION || length > MAX_QUESTION) {
            return refuse(res, 400, `Write a question of ${MIN_QUESTION} to ${MAX_QUESTION} characters`, 'INVALID');
        }

        const now = moment.tz(validTz(tz));
        const categories = await categoriesOf(userId);
        const request = buildQuestion(question, categories, now);
        const ticket = await reserve(userId, maxNeurons(request));
        if (ticket.refused) return refuse(res, 429, REFUSED[ticket.refused], 'AI_LIMIT');

        let filter;
        try {
            const { content, neurons } = await askAi(request);
            if (neurons !== null) await settle(ticket, neurons);
            filter = readFilter(content, categories, now, question);
        } catch (error) {
            reportError(error, 'AI question', userId);
            await refund(userId, ticket);
            return refuse(res, 502, 'Finan AI did not answer. This question was not counted, so you can try again.', 'AI_FAILED');
        }
        await send(res, userId, filter, categories, now);
    } catch (error) {
        return fail(res, error);
    }
};

const answer = async (req, res) => {
    try {
        if (!isAiConfigured()) return refuse(res, 503, 'AI is not available', 'AI_UNAVAILABLE');
        if (!(await isAiOn(req.user.id))) return refuseOff(res);
        const now = moment.tz(validTz(req.body?.tz));
        const categories = await categoriesOf(req.user.id);
        const filter = checkFilter(req.body?.filter, categories, now);
        if (!filter) return refuse(res, 400, 'That filter is not valid', 'INVALID');
        await send(res, req.user.id, filter, categories, now);
    } catch (error) {
        return fail(res, error);
    }
};

// Null for every reason there is no answer, because the user can always choose the category.
const askCategory = async (userId, description, type, categories) => {
    if (!isAiConfigured() || !(await isAiOn(userId))) return null;
    const request = buildCategoryRequest(description, type, categories);
    if (!request) return null;
    const ticket = await reserve(userId, maxNeurons(request));
    if (ticket.refused) return null;
    try {
        const { content, neurons } = await askAi(request);
        if (neurons !== null) await settle(ticket, neurons);
        return readCategory(content, categories);
    } catch (error) {
        reportError(error, 'AI category', userId);
        await refund(userId, ticket);
        return null;
    }
};

// The category for a new entry: known words first, so this also works without AI.
const suggestCategory = async (req, res) => {
    try {
        const { description, type } = req.body || {};
        if (typeof description !== 'string' || !description.trim() || description.length > MAX_DESCRIPTION_LENGTH || !['income', 'expense'].includes(type)) {
            return refuse(res, 400, 'Send a description and a type', 'INVALID');
        }
        const rows = await Category.find({ user: req.user.id, $or: [{ type }, { type: { $exists: false } }] }).select('name group').sort({ _id: 1 }).lean();
        const categories = rows.map(({ name, group }) => ({ name: name.toLowerCase(), saving: group === 'savings' }));
        const known = matchCategory(description, type, categories);
        const category = known ?? await askCategory(req.user.id, description, type, categories.map(c => c.name));
        res.status(200).json(BaseResponseDTO.success('Category', { category, byAi: Boolean(category) && !known }));
    } catch (error) {
        return fail(res, error);
    }
};

module.exports = { getAiStatus, ask, answer, suggestCategory };
