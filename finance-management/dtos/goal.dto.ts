import { BaseRequestDTO, BaseResponseDTO } from './base.dto';
import { MAX_AMOUNT } from './transaction.dto';

const isAmount = (value: unknown, min: number): boolean =>
    typeof value === 'number' && value >= min && value <= MAX_AMOUNT;

const GOAL_KINDS = ['general', 'emergency'];

export class AddGoalRequestDTO extends BaseRequestDTO {
    declare description: any;
    declare price: any;
    declare savedAmount: any;
    declare kind: any;

    constructor(data: Record<string, any>) {
        super(data);
        this.description = data.description;
        this.price = data.price;
        this.savedAmount = data.savedAmount;
        // Outside the allowlist falls back to 'general' rather than erroring — it's a hint, not user text.
        this.kind = GOAL_KINDS.includes(data.kind) ? data.kind : 'general';
    }

    validate(): string[] {
        const errors: string[] = [];
        if (!this.description || typeof this.description !== 'string' || !this.description.trim()) {
            errors.push('Description is required and must be a non-empty string');
        }
        if (!isAmount(this.price, 0) || this.price === 0) {
            errors.push(`Price is required and must be a positive number up to ${MAX_AMOUNT}`);
        }
        if (this.savedAmount !== undefined && !isAmount(this.savedAmount, 0)) {
            errors.push(`savedAmount must be a number between 0 and ${MAX_AMOUNT}`);
        }
        return errors;
    }
}

export class UpdateGoalRequestDTO extends BaseRequestDTO {
    declare savedAmount: any;
    declare addSavings: any;
    declare achieve: any;
    declare description: any;
    declare price: any;

    constructor(data: Record<string, any>) {
        super(data);
        this.savedAmount = data.savedAmount;
        this.addSavings = data.addSavings;
        this.achieve = data.achieve;
        this.description = data.description;
        this.price = data.price;
    }

    validate(): string[] {
        const errors: string[] = [];
        if (this.savedAmount !== undefined && !isAmount(this.savedAmount, 0)) {
            errors.push(`savedAmount must be a number between 0 and ${MAX_AMOUNT}`);
        }
        if (this.addSavings !== undefined) {
            if (!isAmount(this.addSavings, -MAX_AMOUNT)) {
                errors.push(`addSavings must be a number between -${MAX_AMOUNT} and ${MAX_AMOUNT}`);
            } else if (this.savedAmount !== undefined) {
                errors.push('Send savedAmount or addSavings, not both');
            }
        }
        if (this.achieve !== undefined && ![0, 1].includes(this.achieve)) {
            errors.push('achieve must be 0 or 1');
        }
        if (this.description !== undefined && (typeof this.description !== 'string' || !this.description.trim())) {
            errors.push('description must be a non-empty string');
        }
        if (this.price !== undefined && (!isAmount(this.price, 0) || this.price === 0)) {
            errors.push(`price must be a positive number up to ${MAX_AMOUNT}`);
        }
        return errors;
    }
}

export class GoalResponseDTO {
    declare id: any;
    declare description: any;
    declare price: any;
    declare savedAmount: any;
    declare achieve: any;
    declare kind: any;
    declare progress: number;
    declare createdAt: any;
    declare updatedAt: any;

    constructor(goal: Record<string, any>) {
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

export class AddGoalResponseDTO {
    declare goal: GoalResponseDTO;

    constructor(goal: Record<string, any>) {
        this.goal = new GoalResponseDTO(goal);
    }
}

export class GoalDetailResponseDTO {
    declare goal: GoalResponseDTO;

    constructor(goal: Record<string, any>) {
        this.goal = new GoalResponseDTO(goal);
    }
}

export class GetAllGoalsResponseDTO {
    declare goals: GoalResponseDTO[];

    constructor(goals: Array<Record<string, any>>) {
        this.goals = goals.map(g => new GoalResponseDTO(g));
    }
}

export { BaseResponseDTO };
