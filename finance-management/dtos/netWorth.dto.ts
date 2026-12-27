import { BaseRequestDTO, BaseResponseDTO } from './base.dto';
import { sanitizeText, MAX_RAW_TEXT_LENGTH } from './transaction.dto';
import { ASSET_TYPES, LIABILITY_TYPES } from '../models/netWorth.model';
import { toCents } from '../helpers/toCents';

const MAX_ROWS   = 50;
const MAX_LABEL  = 60;
const MAX_AMOUNT = 1e15; // guards against Infinity / overflow arriving as JSON numbers

// A long label is shortened, not rejected, so it is cut to what sanitizeText cleans: a label must never round-trip as markup.
const sanitizeLabel = (value: string) =>
    sanitizeText(value.slice(0, MAX_RAW_TEXT_LENGTH)).slice(0, MAX_LABEL);

// `rows` is only meaningful when `errors` is empty.
const parseHoldings = (input: any, field: string, allowedTypes: string[]) => {
    const errors: string[] = [];
    if (input === undefined) return { rows: undefined, errors };
    if (!Array.isArray(input)) {
        errors.push(`${field} must be an array`);
        return { rows: [], errors };
    }
    if (input.length > MAX_ROWS) {
        errors.push(`${field} cannot have more than ${MAX_ROWS} rows`);
        return { rows: [], errors };
    }

    const rows: Array<Record<string, any>> = [];
    input.forEach((row, i) => {
        if (!row || typeof row !== 'object' || Array.isArray(row)) {
            errors.push(`${field}[${i}] must be an object`);
            return;
        }
        const label = typeof row.label === 'string' ? sanitizeLabel(row.label) : '';
        if (!label) {
            errors.push(`${field}[${i}].label is required and must be a non-empty string`);
            return;
        }
        if (typeof row.amount !== 'number' || !Number.isFinite(row.amount) || row.amount < 0 || row.amount > MAX_AMOUNT) {
            errors.push(`${field}[${i}].amount must be a number between 0 and ${MAX_AMOUNT}`);
            return;
        }
        const type = typeof row.type === 'string' && allowedTypes.includes(row.type) ? row.type : 'other';
        rows.push({ label, amount: toCents(row.amount), type });
    });

    return { rows, errors };
};

export class UpdateNetWorthRequestDTO extends BaseRequestDTO {
    declare assets: Array<Record<string, any>> | undefined;
    declare liabilities: Array<Record<string, any>> | undefined;
    declare _errors: string[];

    constructor(data: Record<string, any>) {
        super(data);
        const a = parseHoldings(data.assets, 'assets', ASSET_TYPES);
        const l = parseHoldings(data.liabilities, 'liabilities', LIABILITY_TYPES);
        this.assets      = a.rows;
        this.liabilities = l.rows;
        this._errors     = [...a.errors, ...l.errors];
        if (data.assets === undefined && data.liabilities === undefined) {
            this._errors.push('At least one of assets or liabilities is required');
        }
    }

    validate(): string[] {
        return this._errors;
    }
}

const sum = (rows: Array<Record<string, any>>) => toCents((rows || []).reduce((s, r) => s + (r.amount || 0), 0));

export class NetWorthResponseDTO {
    declare assets: Array<Record<string, any>>;
    declare liabilities: Array<Record<string, any>>;
    declare totalAssets: number;
    declare totalLiabilities: number;
    declare netWorth: number;
    declare updatedAt: any;

    constructor(doc: Record<string, any>) {
        const assets      = (doc?.assets      || []).map((r: Record<string, any>) => ({ label: r.label, amount: r.amount, type: r.type }));
        const liabilities = (doc?.liabilities || []).map((r: Record<string, any>) => ({ label: r.label, amount: r.amount, type: r.type }));
        this.assets           = assets;
        this.liabilities      = liabilities;
        this.totalAssets      = sum(assets);
        this.totalLiabilities = sum(liabilities);
        this.netWorth         = toCents(this.totalAssets - this.totalLiabilities);
        this.updatedAt        = doc?.updatedAt ?? null;
    }
}

export class NetWorthHistoryResponseDTO {
    declare history: Array<Record<string, any>>;

    constructor(snapshots: Array<Record<string, any>>) {
        this.history = (snapshots || []).map((s: Record<string, any>) => ({
            yearMonth:   s.yearMonth,
            assets:      s.assets,
            liabilities: s.liabilities,
            netWorth:    s.netWorth,
        }));
    }
}

export { BaseResponseDTO };
export { sum as sumHoldings };
