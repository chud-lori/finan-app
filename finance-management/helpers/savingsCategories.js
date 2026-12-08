// @ts-check
const Category = require('../models/category.model');

// Savings outflow is logged as an expense but is retained, not spent — callers exclude it from spend totals, savings rate and anomaly baselines.
/** @param {string|import('mongoose').Types.ObjectId} userId @returns {Promise<Set<string>>} */
const getSavingsCategoryNames = async (userId) => {
    const cats = await Category.find({ user: userId, group: 'savings' })
        .select('name')
        .lean();
    return new Set(cats.map(c => (c.name || '').toLowerCase()));
};

module.exports = { getSavingsCategoryNames };
