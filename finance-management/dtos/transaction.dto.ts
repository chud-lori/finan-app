import { BaseRequestDTO, BaseResponseDTO } from './base.dto';

// Mirrors the schema caps on Transaction.description and Category.name.
export const MAX_DESCRIPTION_LENGTH = 500;
export const MAX_CATEGORY_LENGTH = 100;
export const MAX_AMOUNT = 1e15; // guards against Infinity / overflow arriving as JSON numbers

// Must stay above every field cap: longer text comes back uncleaned, and the caller's own length check rejects it.
export const MAX_RAW_TEXT_LENGTH = 10_000;

// Strip HTML tags and null bytes from text — prevents stored XSS
export const sanitizeText = (s: any) => {
  if (typeof s !== 'string' || s.length > MAX_RAW_TEXT_LENGTH) return s;
  // Matching an unclosed '<' through to the end, then putting it back, keeps this to one pass over the text.
  return s.replace(/<[^>]*(>|$)/g, (match, close) => (close ? '' : match)).replace(/\0/g, '').trim();
};

/**
 * Add Transaction Request DTO
 */
export class AddTransactionRequestDTO extends BaseRequestDTO {
    declare description: any;
    declare amount: any;
    declare category: any;
    declare type: any;
    declare time: any;
    declare transaction_timezone: any;
    declare currency: any;

    constructor(data: Record<string, any>) {
        super(data);
        this.description = sanitizeText(data.description);
        this.amount = data.amount;
        this.category = sanitizeText(data.category);
        this.type = data.type;
        this.time = data.time;
        this.transaction_timezone = data.transaction_timezone;
        this.currency = data.currency || 'IDR';
    }

    validate(): string[] {
        const errors: string[] = [];
        if (!this.description || typeof this.description !== 'string') {
            errors.push('Description is required and must be a string');
        } else if (this.description.length > MAX_DESCRIPTION_LENGTH) {
            errors.push(`Description must be ${MAX_DESCRIPTION_LENGTH} characters or fewer`);
        }
        if (!this.amount || typeof this.amount !== 'number' || this.amount <= 0) {
            errors.push('Amount is required and must be a positive number');
        } else if (this.amount > MAX_AMOUNT) {
            errors.push(`Amount must be ${MAX_AMOUNT} or less`);
        }
        if (!this.category || typeof this.category !== 'string') {
            errors.push('Category is required and must be a string');
        } else if (this.category.length > MAX_CATEGORY_LENGTH) {
            errors.push(`Category must be ${MAX_CATEGORY_LENGTH} characters or fewer`);
        }
        if (!this.type || !['income', 'expense'].includes(this.type)) {
            errors.push('Type is required and must be either "income" or "expense"');
        }
        if (!this.time || typeof this.time !== 'string') {
            errors.push('Time is required and must be a string');
        }
        if (!this.transaction_timezone || typeof this.transaction_timezone !== 'string') {
            errors.push('Transaction timezone is required and must be a string');
        }
        if (this.currency && (typeof this.currency !== 'string' || this.currency.length !== 3)) {
            errors.push('Currency must be a 3-letter string');
        }
        return errors;
    }
}

/**
 * Transaction Response DTO
 */
export class TransactionResponseDTO {
    declare id: any;
    declare description: any;
    declare amount: any;
    declare category: any;
    declare type: any;
    declare currency: any;
    declare time: any;
    declare transaction_timezone: any;
    declare project: any;
    declare createdAt: any;
    declare updatedAt: any;

    constructor(transaction: Record<string, any>) {
        this.id = transaction._id;
        this.description = transaction.description;
        this.amount = transaction.amount;
        this.category = transaction.category;
        this.type = transaction.type;
        this.currency = transaction.currency;
        this.time = transaction.time;
        this.transaction_timezone = transaction.transaction_timezone;
        this.project = transaction.project ?? null;
        this.createdAt = transaction.createdAt;
        this.updatedAt = transaction.updatedAt;
    }
}

/**
 * Balance Response DTO
 */
export class BalanceResponseDTO {
    declare id: any;
    declare amount: any;
    declare updatedAt: any;

    constructor(balance: Record<string, any>) {
        this.id = balance._id;
        this.amount = balance.amount;
        this.updatedAt = balance.updatedAt;
    }
}

/**
 * Add Transaction Response DTO
 */
export class AddTransactionResponseDTO {
    declare transaction: TransactionResponseDTO;
    declare balance: BalanceResponseDTO;

    constructor(transaction: Record<string, any>, balance: Record<string, any>) {
        this.transaction = new TransactionResponseDTO(transaction);
        this.balance = new BalanceResponseDTO(balance);
    }
}

/**
 * Get Transactions Response DTO
 */
export class GetTransactionsResponseDTO {
    declare transactions: TransactionResponseDTO[];
    declare balance: BalanceResponseDTO | null;
    declare total: any;
    declare page: any;
    declare totalPages: any;
    declare limit: any;

    constructor(transactions: Array<Record<string, any>>, balance: Record<string, any>, meta: Record<string, any> = {}) {
        this.transactions = transactions.map((t: Record<string, any>) => new TransactionResponseDTO(t));
        this.balance = balance ? new BalanceResponseDTO(balance) : null;
        this.total = meta.total ?? transactions.length;
        this.page = meta.page ?? 1;
        this.totalPages = meta.totalPages ?? 1;
        this.limit = meta.limit ?? transactions.length;
    }
}

/**
 * Transaction Summary Response DTO
 */
export class TransactionSummaryResponseDTO {
    declare income: any;
    declare expense: any;
    declare transactions: TransactionResponseDTO[];

    constructor(income: Record<string, any>, expense: Record<string, any>, transactions: Record<string, any>) {
        this.income = income;
        this.expense = expense;
        this.transactions = transactions.map((t: Record<string, any>) => new TransactionResponseDTO(t));
    }
}

/**
 * Recommendation Response DTO
 */
export class RecommendationResponseDTO {
    declare actualSpend: any;
    declare projectedTotal: any;
    declare budgetRemaining: any;
    declare desiredSpend: any;
    declare dailyBurnRate: any;
    declare daysElapsed: any;
    declare daysRemaining: any;
    declare savingsRateWithout: any;
    declare savingsRateWith: any;
    declare velocityStatus: any;
    declare canAfford: any;
    declare verdict: any;
    declare cashOnHand: any;
    declare cashSource: { from: 'networth' | 'balance', amount: number, savedAt: Date | null };
    declare liveBalance: number;
    declare investments: any;
    declare emergencyFund: any;
    declare knowsBalances: any;
    declare projectionConfidence: any;
    declare resultRecommendation: any;

    constructor(data: Record<string, any>) {
        this.actualSpend = data.actualSpend;
        this.projectedTotal = data.projectedTotal;
        this.budgetRemaining = data.budgetRemaining;
        this.desiredSpend = data.desiredSpend;
        this.dailyBurnRate = data.dailyBurnRate;
        this.daysElapsed = data.daysElapsed;
        this.daysRemaining = data.daysRemaining;
        this.savingsRateWithout = data.savingsRateWithout;
        this.savingsRateWith = data.savingsRateWith;
        this.velocityStatus = data.velocityStatus;
        this.canAfford = data.canAfford;
        this.verdict = data.verdict;
        this.cashOnHand = data.cashOnHand;
        this.cashSource = data.cashSource;
        this.liveBalance = data.liveBalance;
        this.investments = data.investments;
        this.emergencyFund = data.emergencyFund;
        this.knowsBalances = data.knowsBalances;
        this.projectionConfidence = data.projectionConfidence;
        // backward compat
        this.resultRecommendation = data.canAfford;
    }
}

/**
 * Category Response DTO
 */
export class CategoryResponseDTO {
    declare categories: Record<string, any>;

    constructor(categories: Record<string, any>) {
        this.categories = categories;
    }
}

/**
 * Get By Date Response DTO
 */
export class GetByDateResponseDTO {
    declare transactions: TransactionResponseDTO[];

    constructor(transactions: Array<Record<string, any>>) {
        this.transactions = transactions.map((t: Record<string, any>) => new TransactionResponseDTO(t));
    }
}

/**
 * Delete Transaction Response DTO
 */
export class DeleteTransactionResponseDTO {
    declare id: any;
    declare description: any;
    declare amount: any;
    declare category: any;
    declare type: any;
    declare currency: any;
    declare time: any;
    declare transaction_timezone: any;

    constructor(transaction: Record<string, any>) {
        this.id = transaction._id;
        this.description = transaction.description;
        this.amount = transaction.amount;
        this.category = transaction.category;
        this.type = transaction.type;
        this.currency = transaction.currency;
        this.time = transaction.time;
        this.transaction_timezone = transaction.transaction_timezone;
    }
}

/**
 * Seed Category Response DTO
 */
export class SeedCategoryResponseDTO {
    declare categories: Array<Record<string, any>>;

    constructor(categories: Array<Record<string, any>>) {
        this.categories = categories.map((cat: Record<string, any>) => ({ name: cat.name }));
    }
}

/**
 * Merchants Response DTO
 *
 * `key` is a derived merchant key, safe to render as text: it is built from
 * [a-z ] only, so no user markup survives into it.
 */
export class MerchantsResponseDTO {
    declare merchants: Array<Record<string, any>>;
    declare oneOff: any;
    declare total: any;
    declare merchantCount: any;
    declare year: any;
    declare month: any;
    declare limit: any;

    constructor(result: Record<string, any>, meta: Record<string, any> = {}) {
        this.merchants = (result.merchants || []).map((m: Record<string, any>) => ({
            key: m.key,
            total: m.total,
            count: m.count,
            share: m.share,
            avg: m.avg,
            category: m.category,
            lastDate: m.lastDate,
            txIds: m.txIds,
        }));
        this.oneOff = result.oneOff;
        this.total = result.total;
        this.merchantCount = result.merchantCount;
        this.year = meta.year;
        this.month = meta.month;
        this.limit = meta.limit;
    }
}

export { BaseResponseDTO };
