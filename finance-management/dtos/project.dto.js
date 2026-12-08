// @ts-check
const moment = require('moment-timezone');
const { BaseRequestDTO, BaseResponseDTO } = require('./base.dto');
const { sanitizeText } = require('./transaction.dto');

const MAX_NAME   = 100;
const MAX_BUDGET = 1e15; // guards against Infinity / overflow arriving as JSON numbers
const MAX_TAG_IDS = 500;

const isDate = (/** @type {any} */ value) => typeof value === 'string' && moment(value, 'YYYY-MM-DD', true).isValid();

class CreateProjectRequestDTO extends BaseRequestDTO {
    /** @param {Record<string, any>} data */
    constructor(data) {
        super(data);
        this.name      = typeof data.name === 'string' ? sanitizeText(data.name) : data.name;
        this.budget    = data.budget === undefined || data.budget === null ? 0 : data.budget;
        this.startDate = data.startDate;
        this.endDate   = data.endDate === undefined ? null : data.endDate;
    }

    validate() {
        /** @type {string[]} */
        const errors = [];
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
class UpdateProjectRequestDTO extends BaseRequestDTO {
    /** @param {Record<string, any>} data */
    constructor(data) {
        super(data);
        this.name    = typeof data.name === 'string' ? sanitizeText(data.name) : data.name;
        this.budget  = data.budget;
        this.endDate = data.endDate;
        this.closed  = data.closed;
    }

    validate() {
        /** @type {string[]} */
        const errors = [];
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
class TagProjectRequestDTO extends BaseRequestDTO {
    /** @param {Record<string, any>} data */
    constructor(data) {
        super(data);
        this.transactionIds = data.transactionIds;
        this.from = data.from;
        this.to   = data.to;
    }

    validate() {
        /** @type {string[]} */
        const errors = [];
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
            } else if (this.transactionIds.some(id => typeof id !== 'string')) {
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

class ProjectResponseDTO {
    /** @param {Record<string, any>} doc @param {Record<string, any>} totals */
    constructor(doc, totals = {}) {
        const budget = Math.round(doc.budget || 0);
        const spend  = Math.round(totals.spend || 0);
        this.id              = doc._id;
        this.name            = doc.name;
        this.budget          = budget;
        this.startDate       = doc.startDate;
        this.endDate         = doc.endDate ?? null;
        this.closed          = Boolean(doc.closed);
        this.spend           = spend;
        this.savingsOutflow  = Math.round(totals.savingsOutflow || 0);
        this.txCount         = totals.txCount || 0;
        this.remaining       = budget > 0 ? budget - spend : null;
        this.byCategory      = totals.byCategory || [];
    }
}

module.exports = {
    CreateProjectRequestDTO,
    UpdateProjectRequestDTO,
    TagProjectRequestDTO,
    ProjectResponseDTO,
    BaseResponseDTO,
    MAX_TAG_IDS,
};
