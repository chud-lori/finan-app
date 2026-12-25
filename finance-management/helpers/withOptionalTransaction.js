const mongoose = require('mongoose');
const logger = require('./logger');

/**
 * Runs `fn(session)` inside a MongoDB multi-document transaction.
 * If sessions are unavailable (standalone MongoDB, e.g. local dev without a
 * replica set), falls back to `fn(null)` so the $inc-based balance update
 * still executes atomically at the document level.
 *
 * Error handling: business-logic errors thrown inside fn() should be tagged
 * with `err.statusCode` so callers can distinguish them from system errors.
 */
const withOptionalTransaction = async (fn) => {
    try {
        let result;
        // Not session.withTransaction: only this one resets documents, so a retried save() inserts again.
        await mongoose.connection.transaction(async (session) => { result = await fn(session); });
        return result;
    } catch (err) {
        // Matched narrowly: running fn again after any other failure could write twice.
        if (err.code === 20 || /transaction numbers are only allowed|retryable writes/i.test(err.message || '')) {
            logger.warn(`MongoDB transactions unavailable, writing without one: ${err.message}`);
            return fn(null);
        }
        throw err;
    }
};

module.exports = withOptionalTransaction;
