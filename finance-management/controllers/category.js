const moment   = require('moment-timezone');
const mongoose  = require('mongoose');
const Category  = require('../models/category.model');
const Transaction = require('../models/transaction.model');
const Snapshot = require('../models/snapshot.model');
const MLInsight = require('../models/mlinsight.model');
const { classifyCategories } = require('../helpers/categoryClassifier');
const CategoryBreakdown = require('../models/categoryBreakdown.model');
const cache = require('../helpers/cache');
const { fail } = require('../helpers/requestErrors');
const validTz = require('../helpers/validTz');
const { sanitizeText } = require('../dtos/transaction.dto');
const { toCents } = require('../helpers/toCents');

const isValidId = (id) => mongoose.Types.ObjectId.isValid(id);

const classifyAll = async (req, res) => {
    const userId = req.user.id;
    try {
        const unclassified = await Category.find({ user: userId, group: 'other', groupOverridden: { $ne: true } })
            .select('name').lean();

        if (!unclassified.length) {
            return res.json({ status: 1, data: { classified: 0 } });
        }

        const names = unclassified.map(c => c.name);
        const results = await classifyCategories(names, userId);

        const ops = Object.entries(results)
            .filter(([, r]) => r.group && r.group !== 'other')
            .map(([name, r]) => ({
                updateOne: {
                    filter: { user: userId, name, groupOverridden: { $ne: true } },
                    update: { $set: { group: r.group, groupConfidence: r.confidence } },
                },
            }));

        if (ops.length) {
            await Category.bulkWrite(ops);
            // The cached forecast leaves out savings categories, so a new group changes it.
            await MLInsight.deleteMany({ user: userId });
        }

        cache.invalidateUser(userId);
        return res.json({ status: 1, data: { classified: ops.length, total: names.length } });
    } catch (err) {
        return fail(res, err, 'Classification failed');
    }
};

// Each category entry carries _id so the FE can address mutations by id, never by name.
const getGroupSummary = async (req, res) => {
    const userId = req.user.id;
    const tz     = validTz(req.query.tz);
    const monthParam = req.query.month; // YYYY-MM

    try {
        let start, end;
        if (monthParam && /^\d{4}-\d{2}$/.test(monthParam)) {
            start = moment.tz(monthParam, 'YYYY-MM', tz).startOf('month').toDate();
            end   = moment.tz(monthParam, 'YYYY-MM', tz).endOf('month').toDate();
        } else {
            const now = moment.tz(tz);
            start = now.clone().startOf('month').toDate();
            end   = now.clone().endOf('month').toDate();
        }

        const [txns, cats] = await Promise.all([
            Transaction.find({ user: userId, type: 'expense', time: { $gte: start, $lte: end } })
                .select('category amount').lean(),
            Category.find({ user: userId }).select('name group').lean(),
        ]);

        const catMeta = Object.fromEntries(cats.map(c => [c.name, { group: c.group || 'other', _id: c._id }]));

        const catTotals = {};
        for (const t of txns) {
            catTotals[t.category] = (catTotals[t.category] || 0) + t.amount;
        }

        const GROUP_KEYS = ['essential', 'discretionary', 'savings', 'social', 'income', 'other'];
        const groupTotals = Object.fromEntries(GROUP_KEYS.map(g => [g, 0]));
        const groupCats   = Object.fromEntries(GROUP_KEYS.map(g => [g, []]));

        for (const [name, amount] of Object.entries(catTotals)) {
            const meta = catMeta[name];
            const g    = meta?.group || 'other';
            groupTotals[g] += amount;
            groupCats[g].push({ _id: meta?._id, name, total: toCents(amount) });
        }

        const total = Object.values(groupTotals).reduce((s, v) => s + v, 0);

        const groups = GROUP_KEYS
            .filter(g => groupTotals[g] > 0)
            .map(g => ({
                group:      g,
                total:      toCents(groupTotals[g]),
                pct:        total > 0 ? Math.round((groupTotals[g] / total) * 100) : 0,
                categories: groupCats[g].sort((a, b) => b.total - a.total),
            }))
            .sort((a, b) => b.total - a.total);

        return res.json({
            status: 1,
            data: {
                month: monthParam || moment.tz(tz).format('YYYY-MM'),
                total: toCents(total),
                groups,
                ...Object.fromEntries(GROUP_KEYS.map(g => [g, toCents(groupTotals[g])])),
            },
        });
    } catch (err) {
        return fail(res, err, 'Failed to compute group summary');
    }
};

const VALID_GROUPS = ['essential', 'discretionary', 'savings', 'social', 'income', 'other'];

// groupOverridden = true is what stops classifyAll resetting the user's choice.
const setCategoryGroup = async (req, res) => {
    const userId = req.user.id;
    const { id } = req.params;
    const { group } = req.body;

    if (!isValidId(id)) return res.status(400).json({ status: 0, message: 'Invalid category id' });
    if (!VALID_GROUPS.includes(group)) {
        return res.status(400).json({ status: 0, message: `group must be one of: ${VALID_GROUPS.join(', ')}` });
    }

    try {
        const updated = await Category.findOneAndUpdate(
            { _id: id, user: userId },
            { $set: { group, groupOverridden: true, groupConfidence: 1 } },
            { returnDocument: 'after' }
        ).lean();

        if (!updated) return res.status(404).json({ status: 0, message: 'Category not found' });

        await MLInsight.deleteMany({ user: userId });

        cache.invalidateUser(userId);
        return res.json({ status: 1, data: { _id: updated._id, name: updated.name, group: updated.group } });
    } catch (err) {
        return fail(res, err, 'Failed to update category group');
    }
};

const listCategories = async (req, res) => {
    const userId = req.user.id;
    try {
        const cats = await Category.find({ user: userId })
            .select('name type group groupOverridden')
            .sort({ name: 1 })
            .lean();
        return res.json({ status: 1, data: { categories: cats } });
    } catch (err) {
        return fail(res, err, 'Failed to fetch categories');
    }
};

const deleteCategory = async (req, res) => {
    const userId = req.user.id;
    const { id } = req.params;

    if (!isValidId(id)) return res.status(400).json({ status: 0, message: 'Invalid category id' });

    try {
        const cat = await Category.findOne({ _id: id, user: userId }).lean();
        if (!cat) return res.status(404).json({ status: 0, message: 'Category not found' });

        const escaped = cat.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const txCount = await Transaction.countDocuments({
            user: userId,
            category: { $regex: new RegExp(`^${escaped}$`, 'i') },
        });
        if (txCount > 0) {
            return res.status(409).json({ status: 0, message: `Cannot delete — ${txCount} transaction${txCount > 1 ? 's' : ''} use this category` });
        }

        await Category.deleteOne({ _id: id, user: userId });
        await CategoryBreakdown.deleteOne({ user: userId, category: id });
        cache.invalidateUser(userId);
        return res.json({ status: 1, data: { _id: id, name: cat.name } });
    } catch (err) {
        return fail(res, err, 'Failed to delete category');
    }
};

const renameCategory = async (req, res) => {
    const userId  = req.user.id;
    const { id }  = req.params;
    // Names are stored lowercase everywhere; a mixed-case one here upserts a duplicate and splits the totals.
    const newName = typeof req.body.name === 'string' ? sanitizeText(req.body.name).toLowerCase() : '';

    if (!isValidId(id))    return res.status(400).json({ status: 0, message: 'Invalid category id' });
    if (!newName)          return res.status(400).json({ status: 0, message: 'New name is required' });
    if (newName.length > 100) return res.status(400).json({ status: 0, message: 'Name must be 100 characters or fewer' });

    try {
        const cat = await Category.findOne({ _id: id, user: userId }).lean();
        if (!cat) return res.status(404).json({ status: 0, message: 'Category not found' });

        const escaped = newName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const conflict = await Category.findOne({
            user: userId,
            _id: { $ne: id },
            name: { $regex: new RegExp(`^${escaped}$`, 'i') },
        });
        if (conflict) return res.status(409).json({ status: 0, message: 'A category with that name already exists' });

        const oldEscaped = cat.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        await Transaction.updateMany(
            { user: userId, category: { $regex: new RegExp(`^${oldEscaped}$`, 'i') } },
            { $set: { category: newName } }
        );
        // Savings are matched by name, so history left under the old one would count as spending.
        await Snapshot.updateMany(
            { user: userId, 'byCategory.category': { $regex: new RegExp(`^${oldEscaped}$`, 'i') } },
            { $set: { 'byCategory.$[row].category': newName } },
            { arrayFilters: [{ 'row.category': { $regex: new RegExp(`^${oldEscaped}$`, 'i') } }] }
        );
        // Last, so a rename that failed partway still finds the old name when it is retried.
        await Category.updateOne({ _id: id, user: userId }, { $set: { name: newName } });

        cache.invalidateUser(userId);
        return res.json({ status: 1, data: { _id: id, oldName: cat.name, name: newName } });
    } catch (err) {
        return fail(res, err, 'Failed to rename category');
    }
};

const repairTypes = async (req, res) => {
    const userId = req.user.id;
    try {
        const usage = await Transaction.aggregate([
            { $match: { user: mongoose.Types.ObjectId.isValid(userId) ? new mongoose.Types.ObjectId(userId) : null } },
            { $group: { _id: { name: '$category', type: '$type' }, count: { $sum: 1 } } },
        ]);

        const typeMap = {};
        for (const row of usage) {
            const name = row._id.name?.toLowerCase();
            const type = row._id.type;
            if (!name || !type) continue;
            if (!typeMap[name]) typeMap[name] = { income: 0, expense: 0 };
            typeMap[name][type] = (typeMap[name][type] || 0) + row.count;
        }

        const bulkOps = [];
        for (const [name, counts] of Object.entries(typeMap)) {
            // Income only if ALL its transactions are income.
            const dominant = counts.income > 0 && counts.expense === 0 ? 'income' : 'expense';
            bulkOps.push({
                updateOne: {
                    filter: { user: userId, name: { $regex: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') }, type: { $ne: dominant } },
                    update: { $set: { type: dominant } },
                },
            });
        }

        let updated = 0;
        if (bulkOps.length) {
            const result = await Category.bulkWrite(bulkOps, { ordered: false });
            updated = result.modifiedCount;
        }

        return res.json({ status: 1, data: { updated } });
    } catch (err) {
        return fail(res, err, 'Failed to repair category types');
    }
};

module.exports = { classifyAll, getGroupSummary, setCategoryGroup, listCategories, deleteCategory, renameCategory, repairTypes };
