// A month with no Budget doc of its own must still see Preference.monthlyBudget, and no
// budget comparison counts savings-group outflow as spending.
const chai = require('chai');
const chaiHttp = require('chai-http');
const { expect } = require('chai');
const moment = require('moment-timezone');
const server = require('./server');
const Balance = require('../models/balance.model');
const NetWorth = require('../models/netWorth.model');

chai.use(chaiHttp);

const TZ = 'Asia/Jakarta';

const register = async (suffix) => {
    const creds = {
        name: `Budget ${suffix}`,
        username: `budget${suffix}`,
        email: `budget${suffix}@example.com`,
        password: 'password123',
    };
    await chai.request(server).post('/api/auth/register').send(creds);
    const login = await chai.request(server)
        .post('/api/auth/login')
        .send({ username: creds.username, password: creds.password });
    return { cookie: login.headers['set-cookie'], userId: login.body.data.user.id };
};

// Writes only Preference.monthlyBudget, so no month gets a Budget doc of its own.
const setDefaultBudget = (cookie, amount) => chai.request(server)
    .patch('/api/profile/preferences')
    .set('Cookie', cookie)
    .send({ monthlyBudget: amount });

const addExpense = (cookie, { amount, category, when }) => chai.request(server)
    .post('/api/transaction')
    .set('Cookie', cookie)
    .send({
        description: `${category} outflow`,
        amount,
        category,
        type: 'expense',
        time: when.format('YYYY-MM-DD HH:mm:ss'),
        currency: 'usd',
        transaction_timezone: TZ,
    });

const thisMonth = () => moment.tz(TZ).startOf('month').add(2, 'days').hour(10);
const lastMonth = () => moment.tz(TZ).subtract(1, 'month').startOf('month').add(2, 'days').hour(10);

const getDashboard = async (cookie) => {
    const res = await chai.request(server)
        .get(`/api/transaction?month=${moment.tz(TZ).format('YYYY-MM')}`)
        .set('Cookie', cookie);
    expect(res).to.have.status(200);
    return res.body.data;
};

const getSummary = async (cookie) => {
    const res = await chai.request(server)
        .get(`/api/gamification/summary?tz=${TZ}`)
        .set('Cookie', cookie);
    expect(res).to.have.status(200);
    return res.body.data;
};

describe('Budget resolution and savings exclusion', () => {
    it('reads the saved default for a month that has no budget of its own', async () => {
        const { cookie } = await register('default');
        await setDefaultBudget(cookie, 4_000_000);
        await addExpense(cookie, { amount: 100_000, category: 'food', when: thisMonth() });

        const data = await getDashboard(cookie);
        expect(data.monthlyBudget).to.equal(4_000_000);
    });

    it('counts the budget pillar in the health score when only the default is set', async () => {
        const { cookie } = await register('pillar');
        await setDefaultBudget(cookie, 4_000_000);
        await addExpense(cookie, { amount: 500_000, category: 'food', when: thisMonth() });

        const { health } = await getSummary(cookie);
        const budgetPillar = health.components.find(c => c.key === 'budget');
        expect(budgetPillar.available).to.equal(true);
        expect(budgetPillar.score).to.be.a('number');
    });

    it('awards last month to a default budget the user never set per month', async () => {
        const { cookie } = await register('win');
        await setDefaultBudget(cookie, 4_000_000);
        await addExpense(cookie, { amount: 900_000, category: 'food', when: lastMonth() });

        const { budgetWin } = await getSummary(cookie);
        expect(budgetWin).to.not.equal(null);
        expect(budgetWin.budget).to.equal(4_000_000);
        expect(budgetWin.spent).to.equal(900_000);
    });

    it('leaves savings-group outflow out of the month spend the budget is compared against', async () => {
        const { cookie } = await register('spend');
        await setDefaultBudget(cookie, 4_000_000);
        await addExpense(cookie, { amount: 300_000, category: 'food', when: thisMonth() });
        await addExpense(cookie, { amount: 2_000_000, category: 'stocks', when: thisMonth() });

        const data = await getDashboard(cookie);
        expect(data.monthlyExpense).to.equal(300_000);
    });

    it('still awards last month when savings outflow alone would have broken the budget', async () => {
        const { cookie } = await register('winsavings');
        await setDefaultBudget(cookie, 1_000_000);
        await addExpense(cookie, { amount: 400_000, category: 'food', when: lastMonth() });
        await addExpense(cookie, { amount: 5_000_000, category: 'stocks', when: lastMonth() });

        const { budgetWin } = await getSummary(cookie);
        expect(budgetWin).to.not.equal(null);
        expect(budgetWin.spent).to.equal(400_000);
        expect(budgetWin.saved).to.equal(600_000);
    });

    it('still prefers a per-month budget over the saved default', async () => {
        const { cookie } = await register('permonth');
        await setDefaultBudget(cookie, 4_000_000);
        const month = moment.tz(TZ).format('YYYY-MM');
        const res = await chai.request(server)
            .put(`/api/transaction/budget/${month}`)
            .set('Cookie', cookie)
            .send({ amount: 7_000_000, updateDefault: false });
        expect(res).to.have.status(200);

        const data = await getDashboard(cookie);
        expect(data.monthlyBudget).to.equal(7_000_000);
    });

    describe('the emergency fund part of the health score', () => {
        const emergencyScore = async (cookie) =>
            (await getSummary(cookie)).health.components.find(c => c.key === 'emergency').score;

        const withSpending = async (suffix) => {
            const { cookie, userId } = await register(suffix);
            await addExpense(cookie, { amount: 100, category: 'food', when: lastMonth() });
            await Balance.updateOne({ user: userId }, { $set: { amount: 5000 } });
            return { cookie, user: userId };
        };

        it('reads the money set aside for it when the user tracks that', async () => {
            const { cookie, user } = await withSpending('fund');
            await NetWorth.create({ user, assets: [
                { label: 'Cash', amount: 5000, type: 'cash' },
                { label: 'Rainy day', amount: 200, type: 'emergency_fund' },
                { label: 'Second jar', amount: 100, type: 'emergency_fund' },
            ] });
            expect(await emergencyScore(cookie)).to.equal(50);
        });

        it('reads the balance when no fund is tracked', async () => {
            const { cookie, user } = await withSpending('nofund');
            await NetWorth.create({ user, assets: [{ label: 'Cash', amount: 10, type: 'cash' }] });
            expect(await emergencyScore(cookie)).to.equal(100);
        });
    });

    it('does not call a budget spent to the last cent a win', async () => {
        const { cookie } = await register('lastcent');
        await setDefaultBudget(cookie, 0.8);
        for (const amount of [0.1, 0.7]) await addExpense(cookie, { amount, category: 'food', when: lastMonth() });
        expect((await getSummary(cookie)).budgetWin).to.equal(null);
    });
});
