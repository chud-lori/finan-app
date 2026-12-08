// @ts-check
const { BaseRequestDTO, BaseResponseDTO } = require('./base.dto');

// Mirrors the schema caps on Transaction.description and Category.name.
const MAX_DESCRIPTION_LENGTH = 500;
const MAX_CATEGORY_LENGTH = 100;

// Strip HTML tags and null bytes from text — prevents stored XSS
const sanitizeText = (/** @type {any} */ s) => typeof s === 'string'
  ? s.replace(/<[^>]*>/g, '').replace(/\0/g, '').trim()
  : s;

/**
 * Add Transaction Request DTO
 */
class AddTransactionRequestDTO extends BaseRequestDTO {
    /** @param {Record<string, any>} data */
    constructor(data) {
        super(data);
        this.description = sanitizeText(data.description);
        this.amount = data.amount;
        this.category = sanitizeText(data.category);
        this.type = data.type;
        this.time = data.time;
        this.transaction_timezone = data.transaction_timezone;
        this.currency = data.currency || 'IDR';
    }

    validate() {
        /** @type {string[]} */
        const errors = [];
        if (!this.description || typeof this.description !== 'string') {
            errors.push('Description is required and must be a string');
        } else if (this.description.length > MAX_DESCRIPTION_LENGTH) {
            errors.push(`Description must be ${MAX_DESCRIPTION_LENGTH} characters or fewer`);
        }
        if (!this.amount || typeof this.amount !== 'number' || this.amount <= 0) {
            errors.push('Amount is required and must be a positive number');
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
class TransactionResponseDTO {
    /** @param {Record<string, any>} transaction */
    constructor(transaction) {
        this.id = transaction._id;
        this.description = transaction.description;
        this.amount = transaction.amount;
        this.category = transaction.category;
        this.type = transaction.type;
        this.currency = transaction.currency;
        this.time = transaction.time;
        this.transaction_timezone = transaction.transaction_timezone;
        this.createdAt = transaction.createdAt;
        this.updatedAt = transaction.updatedAt;
    }
}

/**
 * Balance Response DTO
 */
class BalanceResponseDTO {
    /** @param {Record<string, any>} balance */
    constructor(balance) {
        this.id = balance._id;
        this.amount = balance.amount;
        this.updatedAt = balance.updatedAt;
    }
}

/**
 * Add Transaction Response DTO
 */
class AddTransactionResponseDTO {
    /** @param {Record<string, any>} transaction @param {Record<string, any>} balance */
    constructor(transaction, balance) {
        this.transaction = new TransactionResponseDTO(transaction);
        this.balance = new BalanceResponseDTO(balance);
    }
}

/**
 * Get Transactions Response DTO
 */
class GetTransactionsResponseDTO {
    /** @param {Array<Record<string, any>>} transactions @param {Record<string, any>} balance @param {Record<string, any>} [meta] */
    constructor(transactions, balance, meta = {}) {
        this.transactions = transactions.map((/** @type {Record<string, any>} */ t) => new TransactionResponseDTO(t));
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
class TransactionSummaryResponseDTO {
    /** @param {Record<string, any>} income @param {Record<string, any>} expense @param {Record<string, any>} transactions */
    constructor(income, expense, transactions) {
        this.income = income;
        this.expense = expense;
        this.transactions = transactions.map((/** @type {Record<string, any>} */ t) => new TransactionResponseDTO(t));
    }
}

/**
 * Recommendation Response DTO
 */
class RecommendationResponseDTO {
    /** @param {Record<string, any>} data */
    constructor(data) {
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
class CategoryResponseDTO {
    /** @param {Record<string, any>} categories */
    constructor(categories) {
        this.categories = categories;
    }
}

/**
 * Get By Date Response DTO
 */
class GetByDateResponseDTO {
    /** @param {Array<Record<string, any>>} transactions */
    constructor(transactions) {
        this.transactions = transactions.map((/** @type {Record<string, any>} */ t) => new TransactionResponseDTO(t));
    }
}

/**
 * Delete Transaction Response DTO
 */
class DeleteTransactionResponseDTO {
    /** @param {Record<string, any>} transaction */
    constructor(transaction) {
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
class SeedCategoryResponseDTO {
    /** @param {Array<Record<string, any>>} categories */
    constructor(categories) {
        this.categories = categories.map((/** @type {Record<string, any>} */ cat) => ({ name: cat.name }));
    }
}

/**
 * Merchants Response DTO
 *
 * `key` is a derived merchant key, safe to render as text: it is built from
 * [a-z ] only, so no user markup survives into it.
 */
class MerchantsResponseDTO {
    /** @param {Record<string, any>} result @param {Record<string, any>} meta */
    constructor(result, meta = {}) {
        this.merchants = (result.merchants || []).map((/** @type {Record<string, any>} */ m) => ({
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

module.exports = {
    MAX_DESCRIPTION_LENGTH,
    MAX_CATEGORY_LENGTH,
    AddTransactionRequestDTO,
    TransactionResponseDTO,
    BalanceResponseDTO,
    AddTransactionResponseDTO,
    GetTransactionsResponseDTO,
    TransactionSummaryResponseDTO,
    RecommendationResponseDTO,
    CategoryResponseDTO,
    GetByDateResponseDTO,
    DeleteTransactionResponseDTO,
    SeedCategoryResponseDTO,
    MerchantsResponseDTO,
    BaseResponseDTO,
    sanitizeText
};
