const mongoose   = require('mongoose');
const Goal       = require('../models/goal.model');
const Allocation = require('../models/allocation.model');
const cache = require('../helpers/cache');
const { fail } = require('../helpers/requestErrors');
const { toCents } = require('../helpers/toCents');
const { AllocateRequestDTO, BaseResponseDTO } = require('../dtos/allocation.dto');
const { GoalResponseDTO } = require('../dtos/goal.dto');
const { MAX_AMOUNT } = require('../dtos/transaction.dto');

const isValidId = (id) => mongoose.Types.ObjectId.isValid(id);

// The Allocation row written here is what suppresses the surplus-sweep / windfall nudge.
const allocate = async (req, res) => {
    const userId = req.user.id;
    const dto    = new AllocateRequestDTO(req.body || {});
    const errors = dto.validate();
    if (errors.length) {
        return res.status(400).json(BaseResponseDTO.error(errors[0], errors));
    }
    if (!isValidId(dto.goalId)) {
        return res.status(400).json(BaseResponseDTO.error('Invalid goal id'));
    }

    try {
        const amount = toCents(dto.amount);

        // Atomic $inc on the goal's own savedAmount — never a shared pool; ownership filtered in the same query.
        const own = { _id: dto.goalId, user: userId };
        const nextSaved = { $round: [{ $add: [{ $ifNull: ['$savedAmount', 0] }, amount] }, 2] };
        const goal = await Goal.findOneAndUpdate(
            { ...own, $expr: { $lte: [nextSaved, MAX_AMOUNT] } },
            { $inc: { savedAmount: amount } },
            { returnDocument: 'after' }
        );
        if (!goal && await Goal.exists(own)) {
            return res.status(400).json(BaseResponseDTO.error(`The saved amount must stay at ${MAX_AMOUNT} or less`));
        }
        if (!goal) {
            return res.status(404).json(BaseResponseDTO.error('Goal not found'));
        }

        if (goal.achieve !== 1 && toCents(goal.savedAmount) >= goal.price) {
            goal.achieve = 1;
            await goal.save();
        }

        await Allocation.create({
            user:      userId,
            source:    dto.source,
            sourceKey: dto.sourceKey,
            goal:      goal._id,
            amount,
        });

        cache.invalidateUser(userId);
        return res.json(BaseResponseDTO.success('Allocation applied', {
            goal:      new GoalResponseDTO(goal),
            allocated: amount,
        }));
    } catch (err) {
        return fail(res, err, 'Failed to allocate');
    }
};

module.exports = { allocate };
