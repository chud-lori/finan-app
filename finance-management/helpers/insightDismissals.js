// @ts-check
const InsightDismissal = require('../models/insightDismissal.model');

/** @param {string|import('mongoose').Types.ObjectId} userId @param {string} kind @returns {Promise<Set<string>>} */
const getDismissedSubjects = async (userId, kind) => {
    const rows = await InsightDismissal
        .find({ user: userId, kind, expiresAt: { $gt: new Date() } })
        .select('subject')
        // Mongoose's inferred model type drops statics, so the cap is read through a cast.
        .limit(/** @type {any} */ (InsightDismissal).MAX_DISMISSALS_PER_USER)
        .lean();
    return new Set(rows.map(r => (r.subject || '').toLowerCase()));
};

module.exports = { getDismissedSubjects };
