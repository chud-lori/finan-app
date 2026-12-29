import { BaseRequestDTO, BaseResponseDTO } from './base.dto';
import { MAX_AMOUNT } from './transaction.dto';

export const SOURCES    = ['surplus', 'windfall'];

export class AllocateRequestDTO extends BaseRequestDTO {
    declare source: any;
    declare sourceKey: any;
    declare goalId: any;
    declare amount: any;

    constructor(data: Record<string, any>) {
        super(data);
        this.source    = data.source;
        this.sourceKey = data.sourceKey;
        this.goalId    = data.goalId;
        this.amount    = data.amount;
    }

    validate(): string[] {
        const errors: string[] = [];
        if (!SOURCES.includes(this.source)) {
            errors.push(`source must be one of: ${SOURCES.join(', ')}`);
        }
        if (!this.sourceKey || typeof this.sourceKey !== 'string' || this.sourceKey.length > 64) {
            errors.push('sourceKey is required and must be a string of at most 64 characters');
        }
        if (!this.goalId || typeof this.goalId !== 'string') {
            errors.push('goalId is required');
        }
        if (typeof this.amount !== 'number' || !Number.isFinite(this.amount) || this.amount <= 0 || this.amount > MAX_AMOUNT) {
            errors.push(`Amount must be a positive number up to ${MAX_AMOUNT}`);
        }
        return errors;
    }
}

export { BaseResponseDTO };
