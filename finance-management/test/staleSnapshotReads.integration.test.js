const chai = require('chai');
const chaiHttp = require('chai-http');
const { expect } = require('chai');
const server = require('./server');
const Snapshot = require('../models/snapshot.model');
const Category = require('../models/category.model');
const cache = require('../helpers/cache');
const { refreshSnapshot, applySnapshotDelta } = require('../helpers/snapshot');

chai.use(chaiHttp);

describe('Reads that depend on snapshots', () => {
    let cookie;
    let userId;

    beforeEach(async () => {
        const creds = { name: 'Snap User', username: 'snapuser', email: 'snap@example.com', password: 'password123' };
        await chai.request(server).post('/api/auth/register').send(creds);
        const login = await chai.request(server).post('/api/auth/login')
            .send({ username: creds.username, password: creds.password });
        cookie = login.headers['set-cookie'];
        userId = login.body.data.user.id;
    });

    it('drops cached analytics once a snapshot has been rebuilt', async () => {
        cache.set(userId, 'recap', 'x', { stale: true });
        await refreshSnapshot(userId, '2026-02');
        expect(cache.get(userId, 'recap', 'x')).to.equal(null);
    });

    it('drops cached analytics once a delta has been applied', async () => {
        cache.set(userId, 'recap', 'x', { stale: true });
        await applySnapshotDelta(userId, '2026-02', { expenseDelta: 10, category: 'food' });
        expect(cache.get(userId, 'recap', 'x')).to.equal(null);
    });

    it('renames the category in past snapshots, whatever its casing, for that user only', async () => {
        const byCategory = [{ category: 'Stocks', total: 200, count: 2 }, { category: 'stocks etf', total: 50, count: 1 }];
        const base = { yearMonth: '2026-02', income: 1000, expense: 250, txCount: 3, byCategory };
        const other = '64b000000000000000000001';
        await Snapshot.create([{ ...base, user: userId }, { ...base, user: other }]);
        const cat = await Category.findOneAndUpdate(
            { user: userId, name: 'stocks' }, { $set: { group: 'savings', type: 'expense' } }, { upsert: true, returnDocument: 'after' });

        const res = await chai.request(server).patch(`/api/category/${cat._id}/rename`)
            .set('Cookie', cookie).send({ name: 'brokerage' });
        expect(res).to.have.status(200);

        const names = async (user) => (await Snapshot.findOne({ user }).lean()).byCategory.map((c) => c.category);
        expect(await names(userId)).to.deep.equal(['brokerage', 'stocks etf']);
        expect(await names(other)).to.deep.equal(['Stocks', 'stocks etf']);
    });

    it('treats a repeated tz parameter as unknown instead of failing', async () => {
        for (const path of ['/api/transaction/recap', '/api/category/group-summary', '/api/profile/export', '/api/recommendations/zakat', '/api/recommendations/windfall']) {
            const res = await chai.request(server).get(`${path}?tz[]=a`).set('Cookie', cookie);
            expect(res.status, path).to.equal(200);
        }
    });
});
