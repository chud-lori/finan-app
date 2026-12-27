// The ML forecast is judged against the monthly budget and cached in an MLInsight doc whose
// freshness check keys only on the transaction count, so changing the budget has to clear it.
const chai = require('chai');
const chaiHttp = require('chai-http');
const { expect } = require('chai');
const moment = require('moment-timezone');
const server = require('./server');
const cache = require('../helpers/cache');
const User = require('../models/user.model');
const Category = require('../models/category.model');
const MLInsight = require('../models/mlinsight.model');

chai.use(chaiHttp);

describe('Budget change invalidates the cached ML forecast', () => {
    let authCookie;
    const realNow = moment.now;

    beforeEach(async () => {
        // No forecast exists on days 1 to 3, so the month is read from a fixed mid-month date.
        moment.now = () => Date.UTC(2026, 2, 15, 12);
        const creds = {
            name: 'Budget Cache', username: 'budgetcache',
            email: 'budgetcache@example.com', password: 'password123',
        };
        await chai.request(server).post('/api/auth/register').send(creds);
        const login = await chai.request(server).post('/api/auth/login')
            .send({ username: creds.username, password: creds.password });
        authCookie = login.headers['set-cookie'];
    });

    afterEach(() => {
        moment.now = realNow;
    });

    // The forecast needs at least four distinct days of spend to produce a pace.
    const seedSpend = async () => {
        const now = moment.utc();
        for (let day = 1; day <= 5; day++) {
            await chai.request(server).post('/api/transaction').set('Cookie', authCookie).send({
                description: 'groceries',
                category: 'food',
                amount: 20,
                type: 'expense',
                time: now.clone().date(day).hour(10).format('YYYY-MM-DD HH:mm:ss'),
                transaction_timezone: 'UTC',
            });
        }
    };

    const getInsights = () => chai.request(server)
        .get('/api/transaction/ml-insights?tz=UTC').set('Cookie', authCookie);

    it('serves the new budget after it changes, without a forced refresh', async () => {
        await seedSpend();
        const yearMonth = moment.utc().format('YYYY-MM');

        const setBudget = (amount) => chai.request(server)
            .put(`/api/transaction/budget/${yearMonth}`)
            .set('Cookie', authCookie)
            .send({ amount });

        expect(await setBudget(500)).to.have.status(200);

        // Caches a forecast carrying the first budget.
        const first = await getInsights();
        expect(first).to.have.status(200);
        const before = first.body.data.forecast;
        expect(before.budget, 'a budget must reach the forecast for this to prove anything').to.equal(500);

        const changed = 900;
        expect(await setBudget(changed)).to.have.status(200);

        // No new transactions, so the tx-count freshness check still matches the cached doc.
        const second = await getInsights();
        expect(second).to.have.status(200);
        expect(second.body.data.forecast.budget).to.equal(changed);
    });

    it('drops the cached forecast when a category moves into savings', async () => {
        await seedSpend();
        expect((await getInsights()).body.data.forecast.spent_so_far).to.equal(100);

        const { categories } = (await chai.request(server).get('/api/category').set('Cookie', authCookie)).body.data;
        const food = categories.find(c => c.name === 'food');
        const moved = await chai.request(server).patch(`/api/category/${food._id}/group`)
            .set('Cookie', authCookie).send({ group: 'savings' });
        expect(moved).to.have.status(200);

        expect((await getInsights()).body.data.forecast?.spent_so_far ?? 0).to.equal(0);
    });

    it('drops the cached forecast when categories are classified', async () => {
        const user = await User.findOne({ username: 'budgetcache' }).lean();
        await Category.create({ user: user._id, name: 'index fund', group: 'other' });
        await MLInsight.create({ user: user._id, yearMonth: '2026-03', generatedAt: new Date(), txCountSnapshot: 0 });

        const res = await chai.request(server).post('/api/category/classify-all').set('Cookie', authCookie);
        expect(res.body.data.classified).to.be.above(0);
        expect(await MLInsight.countDocuments({ user: user._id })).to.equal(0);
    });

    it('judges against a new default budget', async () => {
        await seedSpend();
        const setDefault = (monthlyBudget) => chai.request(server).patch('/api/profile/preferences')
            .set('Cookie', authCookie).send({ monthlyBudget });

        expect(await setDefault(500)).to.have.status(200);
        expect((await getInsights()).body.data.forecast.budget).to.equal(500);
        expect(await setDefault(900)).to.have.status(200);
        expect((await getInsights()).body.data.forecast.budget).to.equal(900);
    });

    it('clears the other cached answers when preferences change', async () => {
        const user = await User.findOne({ username: 'budgetcache' }).lean();
        cache.set(String(user._id), 'recap', 'any', { stale: true }, cache.version(String(user._id)));
        await chai.request(server).patch('/api/profile/preferences').set('Cookie', authCookie).send({ monthlyBudget: 700 });
        expect(cache.get(String(user._id), 'recap', 'any')).to.not.be.ok;
    });

    it('judges this month against a new default set from another month', async () => {
        await seedSpend();
        const setFor = (yearMonth, amount, updateDefault) => chai.request(server)
            .put(`/api/transaction/budget/${yearMonth}`).set('Cookie', authCookie).send({ amount, updateDefault });

        await setFor('2026-02', 500, true);
        expect((await getInsights()).body.data.forecast.budget).to.equal(500);
        await setFor('2026-02', 900, true);
        expect((await getInsights()).body.data.forecast.budget).to.equal(900);
    });
});
