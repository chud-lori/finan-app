// @ts-check
// In-process, so it does not survive a restart or hold across multiple instances.

const logger = require('./logger');

const DEFAULT_TTL_MS = 5 * 60 * 1000; // 5 minutes

class AnalyticsCache {
    /** @param {number} [ttlMs] */
    constructor(ttlMs = DEFAULT_TTL_MS) {
        /** @type {Map<string, { value: any, expiresAt: number }>} */
        this._store = new Map();
        this._ttl = ttlMs;
        /** @type {Map<string, number>} */
        this._versions = new Map();
        setInterval(() => this._sweep(), ttlMs).unref();
    }

    /** @param {string|import('mongoose').Types.ObjectId} userId @param {string} endpoint @param {string} params */
    _key(userId, endpoint, params) {
        return `${userId}:${endpoint}:${params}`;
    }

    /** @param {string|import('mongoose').Types.ObjectId} userId @param {string} endpoint @param {string} [params] @returns {any} */
    get(userId, endpoint, params = '') {
        const k = this._key(userId, endpoint, params);
        const entry = this._store.get(k);
        if (!entry) return null;
        if (Date.now() > entry.expiresAt) {
            this._store.delete(k);
            return null;
        }
        return entry.value;
    }

    // Take this before querying and hand it to `set`, which then drops a result that a write has outdated.
    /** @param {string|import('mongoose').Types.ObjectId} userId */
    version(userId) {
        return this._versions.get(String(userId)) || 0;
    }

    /** @param {string|import('mongoose').Types.ObjectId} userId @param {string} endpoint @param {string} params @param {any} value @param {number} [version] */
    set(userId, endpoint, params, value, version) {
        // Without this, a caller that omits `value` caches undefined under a real key.
        if (value === undefined) {
            logger.warn(`Analytics cache: ignoring a set with no value for endpoint "${endpoint}"`);
            return;
        }
        if (version !== undefined && version !== this.version(userId)) return;
        this._store.set(this._key(userId, endpoint, params), {
            value,
            expiresAt: Date.now() + this._ttl,
        });
    }

    // Call after any write that changes the user's transaction data.
    /** @param {string|import('mongoose').Types.ObjectId} userId */
    invalidateUser(userId) {
        this._versions.set(String(userId), this.version(userId) + 1);
        const prefix = `${userId}:`;
        for (const key of this._store.keys()) {
            if (key.startsWith(prefix)) this._store.delete(key);
        }
    }

    _sweep() {
        const now = Date.now();
        for (const [key, entry] of this._store.entries()) {
            if (now > entry.expiresAt) this._store.delete(key);
        }
    }
}

module.exports = new AnalyticsCache();
