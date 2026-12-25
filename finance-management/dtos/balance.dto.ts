import { BaseRequestDTO } from './base.dto';

const MAX_AMOUNT = 1e15;

export class SetBalanceRequestDTO extends BaseRequestDTO {
    declare amount: any;

    // Negative is allowed: an account can be overdrawn.
    validate(): string[] {
        return typeof this.amount === 'number' && Math.abs(this.amount) <= MAX_AMOUNT
            ? []
            : [`amount must be a number between -${MAX_AMOUNT} and ${MAX_AMOUNT}`];
    }
}
