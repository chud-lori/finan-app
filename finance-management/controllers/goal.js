const Goal = require('../models/goal.model');
const cache = require('../helpers/cache');
const { toCents } = require('../helpers/toCents');
const { MAX_AMOUNT } = require('../dtos/transaction.dto');
const {
    AddGoalRequestDTO,
    UpdateGoalRequestDTO,
    AddGoalResponseDTO,
    GoalDetailResponseDTO,
    GetAllGoalsResponseDTO,
    BaseResponseDTO
} = require('../dtos/goal.dto');

const addGoal = async (req, res) => {
    try {
        const dto = new AddGoalRequestDTO(req.body);
        const errors = dto.validate();
        if (errors.length > 0) {
            return res.status(400).json(BaseResponseDTO.error('Validation failed', errors));
        }

        const savedAmount = dto.savedAmount ?? 0;

        const goal = await Goal.create({
            user: req.user.id,
            description: dto.description.trim(),
            price: dto.price,
            kind: dto.kind,
            savedAmount,
            // Same rule as updateGoal: a goal created already funded is achieved.
            achieve: savedAmount >= dto.price ? 1 : 0,
        });

        cache.invalidateUser(req.user.id);
        return res.status(201).json(BaseResponseDTO.success('Goal created successfully', new AddGoalResponseDTO(goal)));
    } catch (err) {
        return res.status(500).json(BaseResponseDTO.error('Failed to create goal', err.message));
    }
};

const getGoalDetail = async (req, res) => {
    try {
        const goal = await Goal.findOne({ _id: req.params.goal, user: req.user.id });
        if (!goal) return res.status(404).json(BaseResponseDTO.error('Goal not found'));
        return res.json(BaseResponseDTO.success('Goal detail retrieved', new GoalDetailResponseDTO(goal)));
    } catch (err) {
        return res.status(500).json(BaseResponseDTO.error('Failed to get goal detail', err.message));
    }
};

const getAllGoals = async (req, res) => {
    try {
        const goals = await Goal.find({ user: req.user.id }).sort({ achieve: 1, createdAt: -1 });
        return res.json(BaseResponseDTO.success('All goals retrieved', new GetAllGoalsResponseDTO(goals)));
    } catch (err) {
        return res.status(500).json(BaseResponseDTO.error('Failed to get goals', err.message));
    }
};

const updateGoal = async (req, res) => {
    try {
        const dto = new UpdateGoalRequestDTO(req.body);
        const errors = dto.validate();
        if (errors.length > 0) {
            return res.status(400).json(BaseResponseDTO.error('Validation failed', errors));
        }

        const saved = { $ifNull: ['$savedAmount', 0] };
        const nextSaved = dto.addSavings !== undefined
            ? { $max: [0, { $round: [{ $add: [saved, toCents(dto.addSavings)] }, 2] }] }
            : dto.savedAmount ?? saved;
        const nextPrice = dto.price ?? '$price';

        const set = { savedAmount: nextSaved };
        // $literal, because a name that starts with a dollar sign would be read as a field.
        if (dto.description !== undefined) set.description = { $literal: dto.description.trim() };
        if ([dto.savedAmount, dto.addSavings, dto.price].some(v => v !== undefined)) {
            set.price = nextPrice;
            set.achieve = { $switch: {
                branches: [
                    { case: { $gte: [nextSaved, nextPrice] }, then: 1 },
                    { case: { $or: [{ $lt: [nextSaved, saved] }, { $gt: [nextPrice, '$price'] }] }, then: 0 },
                ],
                default: { $ifNull: ['$achieve', 0] },
            } };
        }
        if (dto.achieve !== undefined) set.achieve = dto.achieve;

        // One update from the stored amounts, so additions sent together all count.
        const own = { _id: req.params.id, user: req.user.id };
        const goal = await Goal.findOneAndUpdate(
            dto.addSavings > 0 ? { ...own, $expr: { $lte: [nextSaved, MAX_AMOUNT] } } : own,
            [{ $set: set }],
            { returnDocument: 'after', updatePipeline: true }
        );
        if (!goal && dto.addSavings > 0 && await Goal.exists(own)) {
            return res.status(400).json(BaseResponseDTO.error(`The saved amount must stay at ${MAX_AMOUNT} or less`));
        }
        if (!goal) return res.status(404).json(BaseResponseDTO.error('Goal not found'));

        cache.invalidateUser(req.user.id);
        return res.json(BaseResponseDTO.success('Goal updated', new GoalDetailResponseDTO(goal)));
    } catch (err) {
        return res.status(500).json(BaseResponseDTO.error('Failed to update goal', err.message));
    }
};

const deleteGoal = async (req, res) => {
    try {
        const goal = await Goal.findOneAndDelete({ _id: req.params.id, user: req.user.id });
        if (!goal) return res.status(404).json(BaseResponseDTO.error('Goal not found'));
        cache.invalidateUser(req.user.id);
        return res.json(BaseResponseDTO.success('Goal deleted'));
    } catch (err) {
        return res.status(500).json(BaseResponseDTO.error('Failed to delete goal', err.message));
    }
};

module.exports = { addGoal, getGoalDetail, getAllGoals, updateGoal, deleteGoal };
