const mongoose    = require('mongoose');
const moment      = require('moment-timezone');
const Project     = require('../models/project.model');
const cache = require('../helpers/cache');
const Transaction = require('../models/transaction.model');
const logger      = require('../helpers/logger');
const { getSavingsCategoryNames } = require('../helpers/savingsCategories');
const {
    CreateProjectRequestDTO,
    UpdateProjectRequestDTO,
    TagProjectRequestDTO,
    ProjectResponseDTO,
    BaseResponseDTO,
} = require('../dtos/project.dto');
const { TransactionResponseDTO } = require('../dtos/transaction.dto');

const isValidId = (id) => mongoose.Types.ObjectId.isValid(id);
const validTz = require('../helpers/validTz');
const { toCents } = require('../helpers/toCents');

// One aggregate for every project the user owns, grouped per project + category.
const aggregateByProject = (userId, projectIds) => Transaction.aggregate([
    { $match: { user: new mongoose.Types.ObjectId(userId), project: { $in: projectIds } } },
    {
        $group: {
            _id:   { project: '$project', category: '$category', type: '$type' },
            total: { $sum: '$amount' },
            count: { $sum: 1 },
        },
    },
]);

const foldTotals = (rows, savingsNames) => {
    const totals = {};
    for (const row of rows) {
        const key = String(row._id.project);
        const t = totals[key] || (totals[key] = { spend: 0, savingsOutflow: 0, txCount: 0, byCategory: [] });
        // txCount counts every tagged row; spend and byCategory are the expense side only.
        t.txCount += row.count;
        if (row._id.type !== 'expense') continue;
        // Deliberately includes savings-group categories: a project total is what the thing cost, not a spending rate.
        t.spend += row.total;
        if (savingsNames.has((row._id.category || '').toLowerCase())) t.savingsOutflow += row.total;
        t.byCategory.push({ category: row._id.category, total: toCents(row.total), count: row.count });
    }

    for (const t of Object.values(totals)) {
        t.byCategory.sort((a, b) => b.total - a.total);
    }
    return totals;
};

// A response that carries `spend` must carry the real one, so a patched project is re-totalled too.
const totalsFor = async (userId, projectId) => {
    const [savingsNames, rows] = await Promise.all([
        getSavingsCategoryNames(userId),
        aggregateByProject(userId, [projectId]),
    ]);
    return foldTotals(rows, savingsNames)[String(projectId)];
};

const listProjects = async (req, res) => {
    const userId = req.user.id;
    try {
        const projects = await Project.find({ user: userId })
            .sort({ closed: 1, startDate: -1 })
            .lean();

        if (projects.length === 0) {
            return res.json(BaseResponseDTO.success('Projects retrieved', { projects: [] }));
        }

        const [savingsNames, rows] = await Promise.all([
            getSavingsCategoryNames(userId),
            aggregateByProject(userId, projects.map(p => p._id)),
        ]);
        const totals = foldTotals(rows, savingsNames);

        return res.json(BaseResponseDTO.success('Projects retrieved', {
            projects: projects.map(p => new ProjectResponseDTO(p, totals[String(p._id)])),
        }));
    } catch (err) {
        logger.error(`List projects error: ${err.message}`);
        return res.status(500).json(BaseResponseDTO.error('Failed to list projects'));
    }
};

const PAGE_SIZE = 50;
const MAX_PAGE_SIZE = 100;
const MAX_PAGE = 1_000_000;

const listProjectTransactions = async (req, res) => {
    const userId = req.user.id;
    const { id } = req.params;
    if (!isValidId(id)) {
        return res.status(400).json(BaseResponseDTO.error('Invalid project id'));
    }
    const page  = Math.min(MAX_PAGE, Math.max(1, parseInt(req.query.page) || 1));
    const limit = Math.min(MAX_PAGE_SIZE, Math.max(1, parseInt(req.query.limit) || PAGE_SIZE));

    try {
        if (!await Project.exists({ _id: id, user: userId })) {
            return res.status(404).json(BaseResponseDTO.error('Project not found'));
        }

        const filter = { user: userId, project: id };
        const [total, rows] = await Promise.all([
            Transaction.countDocuments(filter),
            Transaction.find(filter).sort({ time: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean(),
        ]);

        return res.json(BaseResponseDTO.success('Project transactions retrieved', {
            transactions: rows.map(t => new TransactionResponseDTO(t)),
            total,
            page,
            totalPages: Math.ceil(total / limit) || 1,
        }));
    } catch (err) {
        logger.error(`List project transactions error: ${err.message}`);
        return res.status(500).json(BaseResponseDTO.error('Failed to list project transactions'));
    }
};

const createProject = async (req, res) => {
    const userId = req.user.id;
    const dto    = new CreateProjectRequestDTO(req.body || {});
    const errors = dto.validate();
    if (errors.length) {
        return res.status(400).json(BaseResponseDTO.error('Validation failed', errors));
    }

    try {
        const project = await Project.create({
            user:      userId,
            name:      dto.name,
            budget:    toCents(dto.budget),
            startDate: dto.startDate,
            endDate:   dto.endDate,
        });
        return res.status(201).json(BaseResponseDTO.success('Project created', {
            project: new ProjectResponseDTO(project.toObject()),
        }));
    } catch (err) {
        if (err.code === 11000) {
            return res.status(409).json(BaseResponseDTO.error('A project with that name already exists'));
        }
        logger.error(`Create project error: ${err.message}`);
        return res.status(500).json(BaseResponseDTO.error('Failed to create project'));
    }
};

// startDate is not patchable. Moving a project's start would silently change what its date-range tagging meant.
const updateProject = async (req, res) => {
    const userId = req.user.id;
    const { id } = req.params;
    if (!isValidId(id)) {
        return res.status(400).json(BaseResponseDTO.error('Invalid project id'));
    }

    const dto    = new UpdateProjectRequestDTO(req.body || {});
    const errors = dto.validate();
    if (errors.length) {
        return res.status(400).json(BaseResponseDTO.error('Validation failed', errors));
    }

    const patch = {};
    if (dto.name    !== undefined) patch.name    = dto.name;
    if (dto.budget  !== undefined) patch.budget  = toCents(dto.budget);
    if (dto.endDate !== undefined) patch.endDate = dto.endDate;
    if (dto.closed  !== undefined) patch.closed  = dto.closed;

    try {
        // Read first: endDate is only valid against the stored startDate, which this route cannot change.
        const existing = await Project.findOne({ _id: id, user: userId }).select('startDate').lean();
        if (!existing) {
            return res.status(404).json(BaseResponseDTO.error('Project not found'));
        }
        if (patch.endDate && patch.endDate < existing.startDate) {
            return res.status(400).json(BaseResponseDTO.error('Validation failed', ['endDate cannot be before startDate']));
        }

        const project = await Project.findOneAndUpdate(
            { _id: id, user: userId },
            { $set: patch },
            { returnDocument: 'after', runValidators: true },
        ).lean();
        if (!project) {
            return res.status(404).json(BaseResponseDTO.error('Project not found'));
        }
        const totals = await totalsFor(userId, project._id);
        cache.invalidateUser(req.user.id);
        return res.json(BaseResponseDTO.success('Project updated', { project: new ProjectResponseDTO(project, totals) }));
    } catch (err) {
        if (err.code === 11000) {
            return res.status(409).json(BaseResponseDTO.error('A project with that name already exists'));
        }
        logger.error(`Update project error: ${err.message}`);
        return res.status(500).json(BaseResponseDTO.error('Failed to update project'));
    }
};

// Deleting a project never deletes a transaction. It only clears the tag, so the ledger and the balance are untouched.
const deleteProject = async (req, res) => {
    const userId = req.user.id;
    const { id } = req.params;
    if (!isValidId(id)) {
        return res.status(400).json(BaseResponseDTO.error('Invalid project id'));
    }

    try {
        const project = await Project.findOne({ _id: id, user: userId }).select('name').lean();
        if (!project) {
            return res.status(404).json(BaseResponseDTO.error('Project not found'));
        }

        // Clear the tags first: a failure here must not leave rows pointing at a project that no longer exists.
        const cleared = await Transaction.updateMany(
            { user: userId, project: id },
            { $set: { project: null } }, // null, not $unset, so a cleared row is indistinguishable from a never-tagged one
        );
        await Project.deleteOne({ _id: id, user: userId });

        cache.invalidateUser(req.user.id);
        return res.json(BaseResponseDTO.success('Project deleted', {
            id,
            untagged: cleared.matchedCount ?? 0,
        }));
    } catch (err) {
        logger.error(`Delete project error: ${err.message}`);
        return res.status(500).json(BaseResponseDTO.error('Failed to delete project'));
    }
};

// Tagging changes no amount, so it touches neither Balance, Snapshot nor the ML insight cache.
const tagTransactions = async (req, res) => {
    const userId = req.user.id;
    const { id } = req.params;
    if (!isValidId(id)) {
        return res.status(400).json(BaseResponseDTO.error('Invalid project id'));
    }

    const dto    = new TagProjectRequestDTO(req.body || {});
    const errors = dto.validate();
    if (errors.length) {
        return res.status(400).json(BaseResponseDTO.error('Validation failed', errors));
    }

    try {
        const project = await Project.findOne({ _id: id, user: userId }).select('_id').lean();
        if (!project) {
            return res.status(404).json(BaseResponseDTO.error('Project not found'));
        }

        // Every selector is scoped to the owner, so an id belonging to another user simply matches nothing.
        const filter = { user: userId };
        if (dto.transactionIds !== undefined) {
            filter._id = { $in: dto.transactionIds.filter(isValidId) };
        } else {
            const tz = validTz(req.query.tz);
            filter.time = {
                $gte: moment.tz(dto.from, 'YYYY-MM-DD', tz).startOf('day').toDate(),
                $lte: moment.tz(dto.to,   'YYYY-MM-DD', tz).endOf('day').toDate(),
            };
        }

        // matchedCount, not modifiedCount: the schema has timestamps, so an already-tagged row still counts as modified.
        const result = await Transaction.updateMany(filter, { $set: { project: id } });

        cache.invalidateUser(req.user.id);
        return res.json(BaseResponseDTO.success('Transactions tagged', {
            id,
            tagged: result.matchedCount ?? 0,
        }));
    } catch (err) {
        logger.error(`Tag project transactions error: ${err.message}`);
        return res.status(500).json(BaseResponseDTO.error('Failed to tag transactions'));
    }
};

const untagTransaction = async (req, res) => {
    const userId = req.user.id;
    const { id, txId } = req.params;
    if (!isValidId(id) || !isValidId(txId)) {
        return res.status(400).json(BaseResponseDTO.error('Invalid id'));
    }

    try {
        const result = await Transaction.updateOne(
            { _id: txId, user: userId, project: id },
            { $set: { project: null } },
        );
        if ((result.matchedCount ?? 0) === 0) {
            return res.status(404).json(BaseResponseDTO.error('Tagged transaction not found'));
        }
        cache.invalidateUser(req.user.id);
        return res.json(BaseResponseDTO.success('Transaction untagged', { id, transactionId: txId }));
    } catch (err) {
        logger.error(`Untag project transaction error: ${err.message}`);
        return res.status(500).json(BaseResponseDTO.error('Failed to untag transaction'));
    }
};

module.exports = {
    listProjects,
    listProjectTransactions,
    createProject,
    updateProject,
    deleteProject,
    tagTransactions,
    untagTransaction,
};
