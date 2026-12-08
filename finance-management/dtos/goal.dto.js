// @ts-check
const { BaseRequestDTO, BaseResponseDTO } = require('./base.dto');

const GOAL_KINDS = ['general', 'emergency'];

class AddGoalRequestDTO extends BaseRequestDTO {
    /** @param {Record<string, any>} data */
    constructor(data) {
        super(data);
        this.description = data.description;
        this.price = data.price;
        this.savedAmount = data.savedAmount;
        // Outside the allowlist falls back to 'general' rather than erroring — it's a hint, not user text.
        this.kind = GOAL_KINDS.includes(data.kind) ? data.kind : 'general';
    }

    validate() {
        /** @type {string[]} */
        const errors = [];
        if (!this.description || typeof this.description !== 'string' || !this.description.trim()) {
            errors.push('Description is required and must be a non-empty string');
        }
        if (this.price === undefined || typeof this.price !== 'number' || this.price <= 0) {
            errors.push('Price is required and must be a positive number');
        }
        if (this.savedAmount !== undefined && (typeof this.savedAmount !== 'number' || this.savedAmount < 0)) {
            errors.push('savedAmount must be a non-negative number');
        }
        return errors;
    }
}

class UpdateGoalRequestDTO extends BaseRequestDTO {
    /** @param {Record<string, any>} data */
    constructor(data) {
        super(data);
        this.savedAmount = data.savedAmount;
        this.achieve = data.achieve;
        this.description = data.description;
        this.price = data.price;
    }

    validate() {
        /** @type {string[]} */
        const errors = [];
        if (this.savedAmount !== undefined) {
            if (typeof this.savedAmount !== 'number' || this.savedAmount < 0) {
                errors.push('savedAmount must be a non-negative number');
            }
        }
        if (this.achieve !== undefined && ![0, 1].includes(this.achieve)) {
            errors.push('achieve must be 0 or 1');
        }
        if (this.description !== undefined && (typeof this.description !== 'string' || !this.description.trim())) {
            errors.push('description must be a non-empty string');
        }
        if (this.price !== undefined && (typeof this.price !== 'number' || this.price <= 0)) {
            errors.push('price must be a positive number');
        }
        return errors;
    }
}

class GoalResponseDTO {
    /** @param {Record<string, any>} goal */
    constructor(goal) {
        this.id = goal._id;
        this.description = goal.description;
        this.price = goal.price;
        this.savedAmount = goal.savedAmount ?? 0;
        this.achieve = goal.achieve ?? 0;
        this.kind = goal.kind ?? 'general';
        this.progress = goal.price > 0 ? Math.min(100, Math.round(((goal.savedAmount ?? 0) / goal.price) * 100)) : 0;
        this.createdAt = goal.createdAt;
        this.updatedAt = goal.updatedAt;
    }
}

class AddGoalResponseDTO {
    /** @param {Record<string, any>} goal */
    constructor(goal) {
        this.goal = new GoalResponseDTO(goal);
    }
}

class GoalDetailResponseDTO {
    /** @param {Record<string, any>} goal */
    constructor(goal) {
        this.goal = new GoalResponseDTO(goal);
    }
}

class GetAllGoalsResponseDTO {
    /** @param {Array<Record<string, any>>} goals */
    constructor(goals) {
        this.goals = goals.map(g => new GoalResponseDTO(g));
    }
}

module.exports = {
    AddGoalRequestDTO,
    UpdateGoalRequestDTO,
    GoalResponseDTO,
    AddGoalResponseDTO,
    GoalDetailResponseDTO,
    GetAllGoalsResponseDTO,
    BaseResponseDTO
};
