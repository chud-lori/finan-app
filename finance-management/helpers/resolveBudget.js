// @ts-check
const Budget = require('../models/budget.model');
const Preference = require('../models/preference.model');

// A month with no Budget doc of its own inherits Preference.monthlyBudget, which is what
// setBudget writes when the caller ticks "set as default for future months".
/**
 * @param {string|import('mongoose').Types.ObjectId} userId
 * @param {string} [yearMonth]
 * @returns {Promise<number>}
 */
const resolveMonthlyBudget = async (userId, yearMonth) => {
    const [budgetDoc, prefs] = await Promise.all([
        yearMonth
            ? Budget.findOne({ user: userId, yearMonth }).select('amount').lean()
            : Promise.resolve(null),
        Preference.findOne({ user: userId }).select('monthlyBudget').lean(),
    ]);
    return budgetDoc?.amount ?? prefs?.monthlyBudget ?? 0;
};

module.exports = { resolveMonthlyBudget };
