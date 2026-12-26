const chai = require('chai');
const chaiHttp = require('chai-http');
const { expect } = require('chai');
const server = require('./server');

const Transaction = require('../models/transaction.model');

chai.use(chaiHttp);

const HOUR_MS = 60 * 60 * 1000;

const register = async (name) => {
    const creds = { name, username: name, email: `${name}@example.com`, password: 'password123' };
    await chai.request(server).post('/api/auth/register').send(creds);
    const login = await chai.request(server)
        .post('/api/auth/login')
        .send({ username: creds.username, password: creds.password });
    return { cookie: login.headers['set-cookie'], userId: login.body.data.user.id };
};

const entry = (user, hoursAgo, description, category, type = 'expense') => ({
    user, description, category, type, amount: 10, currency: 'usd',
    time: new Date(Date.now() - hoursAgo * HOUR_MS), transaction_timezone: 'UTC',
});

const list = async (cookie) => {
    const res = await chai.request(server).get('/api/transaction/descriptions').set('Cookie', cookie);
    expect(res).to.have.status(200);
    return res.body.data.descriptions;
};

describe('GET /api/transaction/descriptions', () => {
    let cookie, userId;

    beforeEach(async () => {
        ({ cookie, userId } = await register('pastuser'));
    });

    it('needs a login', async () => {
        const res = await chai.request(server).get('/api/transaction/descriptions');
        expect(res).to.have.status(401);
    });

    it('is empty before the first entry', async () => {
        expect(await list(cookie)).to.deep.equal([]);
    });

    it('lists each description once, newest first, with its latest spelling and most used category', async () => {
        await Transaction.insertMany([
            entry(userId, 1, 'Corner Shop', 'gifts'),
            entry(userId, 2, 'Bus ticket', 'transport'),
            entry(userId, 3, 'corner shop', 'food'),
            entry(userId, 4, 'corner shop ', 'food'),
        ]);
        expect(await list(cookie)).to.deep.equal([
            { description: 'Corner Shop', category: 'food', type: 'expense' },
            { description: 'Bus ticket', category: 'transport', type: 'expense' },
        ]);
    });

    it('uses the newest category when two are used equally often', async () => {
        await Transaction.insertMany([
            entry(userId, 1, 'Market', 'food'),
            entry(userId, 2, 'Market', 'gifts'),
        ]);
        expect((await list(cookie))[0].category).to.equal('food');
    });

    it('keeps income and expense apart', async () => {
        await Transaction.insertMany([
            entry(userId, 1, 'Refund', 'other', 'income'),
            entry(userId, 2, 'Refund', 'shopping'),
        ]);
        expect(await list(cookie)).to.have.deep.members([
            { description: 'Refund', category: 'other', type: 'income' },
            { description: 'Refund', category: 'shopping', type: 'expense' },
        ]);
    });

    it('stops at 200 descriptions of a type without crowding out the other type', async () => {
        await Transaction.insertMany([
            ...Array.from({ length: 210 }, (_, i) => entry(userId, i + 1, `Item ${i}`, 'food')),
            entry(userId, 5000, 'Salary', 'salary', 'income'),
        ]);
        const past = await list(cookie);
        expect(past.filter(p => p.type === 'expense')).to.have.length(200);
        expect(past.some(p => p.description === 'Item 0')).to.equal(true);
        expect(past.some(p => p.description === 'Item 209')).to.equal(false);
        expect(past.some(p => p.description === 'Salary')).to.equal(true);
    });

    it('reads no more than 500 entries of a type', async () => {
        await Transaction.insertMany([
            ...Array.from({ length: 500 }, (_, i) => entry(userId, i + 1, 'Coffee', 'food')),
            entry(userId, 5000, 'Long ago', 'gifts'),
        ]);
        expect(await list(cookie)).to.deep.equal([{ description: 'Coffee', category: 'food', type: 'expense' }]);
    });

    it("never shows another user's descriptions", async () => {
        const other = await register('otherpast');
        await Transaction.insertMany([
            entry(other.userId, 1, 'Private clinic', 'health'),
            entry(userId, 2, 'Bus ticket', 'transport'),
        ]);
        expect(await list(cookie)).to.deep.equal([{ description: 'Bus ticket', category: 'transport', type: 'expense' }]);
        expect(await list(other.cookie)).to.deep.equal([{ description: 'Private clinic', category: 'health', type: 'expense' }]);
    });
});
