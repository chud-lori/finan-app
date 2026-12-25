const { expect } = require('chai');
const logger = require('../helpers/logger');
const cache = require('../helpers/cache');

describe('helpers/cache — AnalyticsCache', () => {
    const userId = '507f1f77bcf86cd799439011';
    let warnings;
    let originalWarn;

    beforeEach(() => {
        cache.invalidateUser(userId);
        warnings = [];
        originalWarn = logger.warn;
        logger.warn = (...args) => { warnings.push(args); };
    });

    afterEach(() => {
        logger.warn = originalWarn;
        cache.invalidateUser(userId);
    });

    it('round-trips a value under its own params key', () => {
        cache.set(userId, 'analytics', 'tz=UTC', { total: 5 });

        expect(cache.get(userId, 'analytics', 'tz=UTC')).to.deep.equal({ total: 5 });
        expect(cache.get(userId, 'analytics', 'tz=Asia/Jakarta')).to.equal(null);
    });

    it('drops a result whose reads began before an invalidation', () => {
        const version = cache.version(userId);
        cache.invalidateUser(userId);
        cache.set(userId, 'recap', 'x', { stale: true }, version);
        expect(cache.get(userId, 'recap', 'x')).to.equal(null);

        cache.set(userId, 'recap', 'x', { fresh: true }, cache.version(userId));
        expect(cache.get(userId, 'recap', 'x')).to.deep.equal({ fresh: true });
    });

    it('refuses a set that omits the value instead of caching undefined', () => {
        // A three-argument call binds the params to `params` and leaves `value` undefined.
        cache.set(userId, 'analytics', 'tz=UTC');

        expect(cache.get(userId, 'analytics', 'tz=UTC')).to.equal(null);
        expect(warnings).to.have.length(1);
        expect(warnings[0][0]).to.include('analytics');
    });

    it('leaves an already-cached value in place when a valueless set follows', () => {
        cache.set(userId, 'recap', '2026-12', { narrative: 'ok' });
        cache.set(userId, 'recap', '2026-12');

        expect(cache.get(userId, 'recap', '2026-12')).to.deep.equal({ narrative: 'ok' });
    });
});
