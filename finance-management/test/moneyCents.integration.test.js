// A currency with cents keeps them when a budget, a holding or a goal is stored.
const chai = require('chai');
const chaiHttp = require('chai-http');
const moment = require('moment-timezone');
const { expect } = require('chai');
const server = require('./server');

const Balance          = require('../models/balance.model');
const Snapshot         = require('../models/snapshot.model');
const NetWorthSnapshot = require('../models/netWorthSnapshot.model');

chai.use(chaiHttp);

describe('Amounts with cents', () => {
    let cookie;
    let userId;

    beforeEach(async () => {
        const creds = { name: 'Cents', username: 'centsuser', email: 'cents@example.com', password: 'password123' };
        await chai.request(server).post('/api/auth/register').send(creds);
        const login = await chai.request(server).post('/api/auth/login').send({ username: creds.username, password: creds.password });
        cookie = login.headers['set-cookie'];
        userId = login.body.data.user.id;
    });

    const send = (method, path, body) => chai.request(server)[method](path).set('Cookie', cookie).send(body);
    const read = async (path) => (await chai.request(server).get(path).set('Cookie', cookie)).body.data;

    it('keeps them in holdings, the totals and the monthly reading', async () => {
        const res = await send('put', '/api/networth', {
            assets:      [{ label: 'Cash', amount: 4200.55, type: 'cash' }, { label: 'Fund', amount: 0.1, type: 'investment' }],
            liabilities: [{ label: 'Card', amount: 100.3, type: 'credit_card' }],
        });
        expect(res).to.have.status(200);
        expect(res.body.data.assets.map(a => a.amount)).to.deep.equal([4200.55, 0.1]);
        expect(res.body.data).to.include({ totalAssets: 4200.65, totalLiabilities: 100.3, netWorth: 4100.35 });
        expect(await NetWorthSnapshot.findOne({ user: userId }).lean()).to.include({ assets: 4200.65, liabilities: 100.3, netWorth: 4100.35 });
    });

    it('offers the balance as it is in the first draft', async () => {
        await Balance.updateOne({ user: userId }, { $set: { amount: 1234.56 } }, { upsert: true });
        expect((await read('/api/networth')).assets[0].amount).to.equal(1234.56);
    });

    it('keeps them in a month budget and in the default budget', async () => {
        const month = await send('put', '/api/transaction/budget/2026-05', { amount: 1850.5, updateDefault: false });
        expect(month.body.data.amount).to.equal(1850.5);
        expect((await read('/api/transaction?month=2026-05')).monthlyBudget).to.equal(1850.5);

        const prefs = await send('patch', '/api/profile/preferences', { monthlyBudget: 1900.25 });
        expect(prefs.body.data.monthlyBudget).to.equal(1900.25);
        expect((await read('/api/transaction?month=2026-06')).monthlyBudget).to.equal(1900.25);
    });

    it('keeps them in a goal, added directly or from a surplus', async () => {
        const goal = (await send('post', '/api/goal/add', { description: 'Laptop', price: 899.99, savedAmount: 12.5 })).body.data.goal;
        expect(goal).to.include({ price: 899.99, savedAmount: 12.5 });

        const res = await send('post', '/api/recommendations/allocate', { source: 'surplus', sourceKey: '2026-05', goalId: goal.id, amount: 20.25 });
        expect(res.body.data.allocated).to.equal(20.25);
        expect(res.body.data.goal.savedAmount).to.equal(32.75);
    });

    it('marks a goal reached when cents add up to its price', async () => {
        const goal = (await send('post', '/api/goal/add', { description: 'Headphones', price: 0.8, savedAmount: 0.7 })).body.data.goal;
        const res = await send('post', '/api/recommendations/allocate', { source: 'surplus', sourceKey: '2026-05', goalId: goal.id, amount: 0.1 });
        expect(res.body.data.goal.achieve).to.equal(1);
    });

    it('stores nothing finer than a cent', async () => {
        const res = await send('put', '/api/networth', { assets: [{ label: 'Cash', amount: 10.005001, type: 'cash' }] });
        expect(res.body.data.assets[0].amount).to.equal(10.01);
    });

    it('keeps them in a project budget and in its totals', async () => {
        await send('post', '/api/transaction', { description: 'Paint', category: 'supplies', amount: 20.35, type: 'expense', time: '2026-05-10T10:00:00', transaction_timezone: 'UTC', currency: 'USD' });
        const { project } = (await send('post', '/api/projects', { name: 'Workshop', budget: 100.55, startDate: '2026-05-01' })).body.data;
        expect(project.budget).to.equal(100.55);
        await send('post', `/api/projects/${project.id}/tag`, { from: '2026-05-01', to: '2026-05-31' });
        expect((await read('/api/projects')).projects[0]).to.include({ budget: 100.55, spend: 20.35, remaining: 80.2 });

        const patched = await send('patch', `/api/projects/${project.id}`, { budget: 90.45 });
        expect(patched.body.data.project.budget).to.equal(90.45);
    });

    it('keeps them in a group cap', async () => {
        expect((await send('put', '/api/group-budget/social', { amount: 50.5 })).body.data.cap).to.equal(50.5);
    });

    it('keeps them in the surplus offered for a goal', async () => {
        const yearMonth = moment.tz('UTC').subtract(1, 'month').format('YYYY-MM');
        await Snapshot.create({ user: userId, yearMonth, income: 1000.75, expense: 400.5 });
        await send('post', '/api/goal/add', { description: 'Laptop', price: 5000 });
        const { recommendations } = await read('/api/recommendations?tz=UTC');
        expect(recommendations.find(r => r.id === 'surplus_sweep').figures.amount).to.equal(600.25);
    });
});
