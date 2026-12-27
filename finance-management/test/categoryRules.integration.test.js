const chai = require('chai');
const chaiHttp = require('chai-http');
const { expect } = require('chai');
const server = require('./server');
const { drainBackgroundJobs } = require('../helpers/backgroundJobs');

const Category    = require('../models/category.model');
const Transaction = require('../models/transaction.model');

chai.use(chaiHttp);

describe('Category in use and group totals', () => {
    let cookie, userId;

    beforeEach(async () => {
        const creds = { name: 'Sam', username: 'sam', email: 'sam@example.com', password: 'password123' };
        await chai.request(server).post('/api/auth/register').send(creds);
        const login = await chai.request(server).post('/api/auth/login')
            .send({ identifier: creds.email, password: creds.password });
        cookie = login.headers['set-cookie'];
        userId = login.body.data.user.id;
        // Signup adds the default categories in the background and would overwrite these.
        await drainBackgroundJobs();
        for (const [name, group] of [['food', 'essential'], ['rent', 'essential'], ['games', 'discretionary'], ['stocks', 'savings']]) {
            await Category.updateOne({ user: userId, name }, { $set: { type: 'expense', group } }, { upsert: true });
        }
    });

    const spend = (category, amount, time = '2026-03-10T12:00:00Z', type = 'expense') => Transaction.create({
        user: userId, description: 'Entry', category, amount, type, time: new Date(time),
        currency: 'USD', transaction_timezone: 'UTC',
    });

    const remove = async (name) => {
        const { _id } = await Category.findOne({ user: userId, name }).lean();
        const res = await chai.request(server).delete(`/api/category/${_id}`).set('Cookie', cookie);
        return { res, left: await Category.countDocuments({ _id }) };
    };

    it('refuses to delete a category that a transaction uses, whatever the letter case', async () => {
        await spend('Food', 20);

        const { res, left } = await remove('food');
        expect(res).to.have.status(409);
        expect(res.body.message).to.include('1 transaction use');
        expect(left).to.equal(1);
    });

    it('deletes a category that nothing uses', async () => {
        await spend('food', 20);

        const { res, left } = await remove('games');
        expect(res).to.have.status(200);
        expect(left).to.equal(0);
    });

    it('adds up each group for the month asked for, the savings group included', async () => {
        await spend('food', 100);
        await spend('food', 50);
        await spend('rent', 450);
        await spend('games', 100);
        await spend('stocks', 300);
        await spend('salary', 5000, undefined, 'income');
        await spend('food', 999, '2026-02-28T23:59:59Z');
        await spend('food', 999, '2026-04-01T00:00:00Z');

        const res = await chai.request(server)
            .get('/api/category/group-summary?month=2026-03&tz=UTC').set('Cookie', cookie);

        expect(res).to.have.status(200);
        const { data } = res.body;
        expect(data).to.include({ total: 1000, essential: 600, discretionary: 100, savings: 300, social: 0, income: 0, other: 0 });
        expect(data.groups.map(g => [g.group, g.total, g.pct])).to.deep.equal([
            ['essential', 600, 60], ['savings', 300, 30], ['discretionary', 100, 10],
        ]);
        expect(data.groups[0].categories.map(c => [c.name, c.total])).to.deep.equal([['rent', 450], ['food', 150]]);
    });
});
