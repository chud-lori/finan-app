import moment from 'moment-timezone';
import { BaseRequestDTO, BaseResponseDTO } from './base.dto';
import { sanitizeText } from './transaction.dto';
import { toCents } from '../helpers/toCents';

const MAX_NAME   = 100;
const MAX_BUDGET = 1e15; // guards against Infinity / overflow arriving as JSON numbers
export const MAX_TAG_IDS = 500;

const isDate = (value: any) => typeof value === 'string' && moment(value, 'YYYY-MM-DD', true).isValid();

export class CreateProjectRequestDTO extends BaseRequestDTO {
    declare name: any;
    declare budget: any;
    declare startDate: any;
    declare endDate: any;

    constructor(data: Record<string, any>) {
        super(data);
        this.name      = typeof data.name === 'string' ? sanitizeText(data.name) : data.name;
        this.budget    = data.budget === undefined || data.budget === null ? 0 : data.budget;
        this.startDate = data.startDate;
        this.endDate   = data.endDate === undefined ? null : data.endDate;
    }

    validate(): string[] {
        const errors: string[] = [];
        if (!this.name || typeof this.name !== 'string') {
            errors.push('name is required and must be a string');
        } else if (this.name.length > MAX_NAME) {
            errors.push(`name must be ${MAX_NAME} characters or fewer`);
        }
        if (typeof this.budget !== 'number' || !Number.isFinite(this.budget) || this.budget < 0 || this.budget > MAX_BUDGET) {
            errors.push('budget must be a number between 0 and ' + MAX_BUDGET);
        }
        if (!isDate(this.startDate)) {
            errors.push('startDate is required and must be YYYY-MM-DD');
        }
        if (this.endDate !== null && !isDate(this.endDate)) {
            errors.push('endDate must be YYYY-MM-DD or null');
        }
        if (isDate(this.startDate) && isDate(this.endDate) && this.endDate < this.startDate) {
            errors.push('endDate cannot be before startDate');
        }
        return errors;
    }
}

// Every field is optional; `undefined` means "leave it alone" and only `endDate` accepts an explicit null.
export class UpdateProjectRequestDTO extends BaseRequestDTO {
    declare name: any;
    declare budget: any;
    declare endDate: any;
    declare closed: any;

    constructor(data: Record<string, any>) {
        super(data);
        this.name    = typeof data.name === 'string' ? sanitizeText(data.name) : data.name;
        this.budget  = data.budget;
        this.endDate = data.endDate;
        this.closed  = data.closed;
    }

    validate(): string[] {
        const errors: string[] = [];
        if (this.name !== undefined && (!this.name || typeof this.name !== 'string' || this.name.length > MAX_NAME)) {
            errors.push(`name must be a non-empty string of at most ${MAX_NAME} characters`);
        }
        if (this.budget !== undefined
            && (typeof this.budget !== 'number' || !Number.isFinite(this.budget) || this.budget < 0 || this.budget > MAX_BUDGET)) {
            errors.push('budget must be a number between 0 and ' + MAX_BUDGET);
        }
        if (this.endDate !== undefined && this.endDate !== null && !isDate(this.endDate)) {
            errors.push('endDate must be YYYY-MM-DD or null');
        }
        if (this.closed !== undefined && typeof this.closed !== 'boolean') {
            errors.push('closed must be a boolean');
        }
        if (this.name === undefined && this.budget === undefined && this.endDate === undefined && this.closed === undefined) {
            errors.push('At least one of name, budget, endDate or closed is required');
        }
        return errors;
    }
}

// Two ways to select rows: an explicit id list from the ledger view, or a date range for tagging retroactively.
export class TagProjectRequestDTO extends BaseRequestDTO {
    declare transactionIds: any;
    declare from: any;
    declare to: any;

    constructor(data: Record<string, any>) {
        super(data);
        this.transactionIds = data.transactionIds;
        this.from = data.from;
        this.to   = data.to;
    }

    validate(): string[] {
        const errors: string[] = [];
        const byIds   = this.transactionIds !== undefined;
        const byRange = this.from !== undefined || this.to !== undefined;

        if (byIds === byRange) {
            errors.push('Provide either transactionIds or a from/to date range');
            return errors;
        }

        if (byIds) {
            if (!Array.isArray(this.transactionIds) || this.transactionIds.length === 0) {
                errors.push('transactionIds must be a non-empty array');
            } else if (this.transactionIds.length > MAX_TAG_IDS) {
                errors.push(`transactionIds cannot have more than ${MAX_TAG_IDS} entries`);
            } else if (this.transactionIds.some((id: any) => typeof id !== 'string')) {
                errors.push('transactionIds must be an array of ids');
            }
        } else {
            if (!isDate(this.from)) errors.push('from must be YYYY-MM-DD');
            if (!isDate(this.to))   errors.push('to must be YYYY-MM-DD');
            if (isDate(this.from) && isDate(this.to) && this.to < this.from) {
                errors.push('to cannot be before from');
            }
        }
        return errors;
    }
}

export class ProjectResponseDTO {
    declare id: any;
    declare name: any;
    declare budget: number;
    declare startDate: any;
    declare endDate: any;
    declare closed: boolean;
    declare spend: number;
    declare savingsOutflow: number;
    declare txCount: any;
    declare remaining: number | null;
    declare byCategory: any;

    constructor(doc: Record<string, any>, totals: Record<string, any> = {}) {
        const budget = toCents(doc.budget || 0);
        const spend  = toCents(totals.spend || 0);
        this.id              = doc._id;
        this.name            = doc.name;
        this.budget          = budget;
        this.startDate       = doc.startDate;
        this.endDate         = doc.endDate ?? null;
        this.closed          = Boolean(doc.closed);
        this.spend           = spend;
        this.savingsOutflow  = toCents(totals.savingsOutflow || 0);
        this.txCount         = totals.txCount || 0;
        this.remaining       = budget > 0 ? toCents(budget - spend) : null;
        this.byCategory      = totals.byCategory || [];
    }
}

export { BaseResponseDTO };
