const chai = require('chai');
const chaiHttp = require('chai-http');
const { expect } = require('chai');
const moment = require('moment-timezone');
const mongoose = require('mongoose');
const server = require('./server');

const Category = require('../models/category.model');
const Goal = require('../models/goal.model');
const MLInsight = require('../models/mlinsight.model');
const Snapshot = require('../models/snapshot.model');
const Transaction = require('../models/transaction.model');

chai.use(chaiHttp);

const TZ = 'UTC';

const register = async (suffix) => {
    const creds = { name: `Acc ${suffix}`, username: `acc${suffix}`, email: `acc${suffix}@example.com`, password: 'password123' };
    await chai.request(server).post('/api/auth/register').send(creds);
    const login = await chai.request(server)
        .post('/api/auth/login')
        .send({ username: creds.username, password: creds.password });
    const userId = login.body.data.user.id;
    await Category.create({ user: userId, name: 'index fund', type: 'expense', group: 'savings' });
    return { cookie: login.headers['set-cookie'], userId };
};

const log = (user, type, amount, category, monthsAgo = 0) => Transaction.create({
    user, type, amount, category, description: category, currency: 'USD', transaction_timezone: TZ,
    time: moment.tz(TZ).subtract(monthsAgo, 'months').startOf('month').add(1, 'hour').toDate(),
});

const getNudges = async (cookie) => {
    const res = await chai.request(server).get(`/api/recommendations?tz=${TZ}`).set('Cookie', cookie);
    expect(res).to.have.status(200);
    return res.body.data.recommendations;
};

const byId = (recs, id) => recs.find(r => r.id === id);

describe('Nudges say what is true', () => {
    it('counts a savings transfer as saved, not as overspending', async () => {
        const { cookie, userId } = await register('transfer');
        await log(userId, 'income', 1000, 'salary');
        await log(userId, 'expense', 400, 'food');
        await log(userId, 'expense', 900, 'Index Fund');

        const recs = await getNudges(cookie);
        expect(byId(recs, 'overspending_month')).to.equal(undefined);
        expect(byId(recs, 'savings_rate_good').title).to.contain('60%');
    });

    it('still warns about real overspending, and links to the 50/30/20 tool', async () => {
        const { cookie, userId } = await register('over');
        await log(userId, 'income', 1000, 'salary');
        await log(userId, 'expense', 1500, 'food');
        await log(userId, 'expense', 300, 'index fund');

        const nudge = byId(await getNudges(cookie), 'overspending_month');
        expect(nudge.figures.to).to.equal(1500);
        expect(nudge.cta.href).to.equal('/recommendation?tool=rule');
    });

    it('never tells someone to cut back on saving', async () => {
        const { cookie, userId } = await register('saver');
        for (const m of [1, 2, 3]) await log(userId, 'expense', 100, 'index fund', m);
        await log(userId, 'expense', 400, 'index fund');
        await log(userId, 'expense', 400, 'index fund');

        const recs = await getNudges(cookie);
        expect(recs.filter(r => r.id.startsWith('overspend_'))).to.deep.equal([]);
    });

    it('sizes the emergency fund from spending alone, with no amount in the link', async () => {
        const { cookie, userId } = await register('emergency');
        await log(userId, 'expense', 300, 'food', 1);
        await log(userId, 'expense', 9000, 'index fund', 1);

        const { cta } = byId(await getNudges(cookie), 'emergency_fund');
        expect(cta.href).to.equal('/recommendation?tool=emergency');
        expect(cta.prefill).to.deep.equal({ monthly: 100, saved: 0 });
    });

    it('does not judge a goal against a deadline nobody set', async () => {
        const { cookie, userId } = await register('goal');
        await Goal.collection.insertOne({
            user: new mongoose.Types.ObjectId(userId), description: 'House', price: 50000,
            savedAmount: 1000, achieve: 0, createdAt: moment().subtract(200, 'days').toDate(),
        });

        const recs = await getNudges(cookie);
        expect(recs.filter(r => r.id.startsWith('goal_behind_'))).to.deep.equal([]);
    });

    it('stays quiet about a leftover that is tiny next to what left the account', async () => {
        const { cookie, userId } = await register('tiny');
        await Goal.create({ user: userId, description: 'Laptop', price: 1500 });
        await Snapshot.create({
            user: userId, yearMonth: moment.tz(TZ).startOf('month').subtract(1, 'month').format('YYYY-MM'),
            income: 9080, expense: 9050, txCount: 3,
        });
        expect(byId(await getNudges(cookie), 'surplus_sweep')).to.equal(undefined);
    });

    it('hands the seasonal set-aside over outside the link, under a name that clears the tip', async () => {
        const { cookie, userId } = await register('season');
        const next = moment.tz(TZ).startOf('month').add(1, 'month');
        const rows = [];
        for (let i = 1; i <= 24; i++) {
            const month = moment.tz(TZ).startOf('month').subtract(i, 'months');
            rows.push({ user: userId, yearMonth: month.format('YYYY-MM'), income: 0, expense: month.month() === next.month() ? 3000 : 1000, txCount: 1 });
        }
        await Snapshot.insertMany(rows);

        const { cta } = byId(await getNudges(cookie), 'seasonal_lookahead');
        expect(cta.href).to.equal('/recommendation?tool=goal');
        expect(cta.prefill.target).to.be.greaterThan(0);

        // A goal saved for an earlier year must not silence this one.
        await Goal.create({ user: userId, description: cta.prefill.name.replace(/\d{4}/, y => y - 1), price: 100 });
        expect(byId(await getNudges(cookie), 'seasonal_lookahead')).to.not.equal(undefined);

        await Goal.create({ user: userId, description: cta.prefill.name, price: cta.prefill.target });
        expect(byId(await getNudges(cookie), 'seasonal_lookahead')).to.equal(undefined);
    });

    it('counts unusual purchases from the running month only', async () => {
        const { cookie, userId } = await register('unusual');
        const row = (monthsAgo, anomalyCount) => MLInsight.create({
            user: userId, yearMonth: moment.tz(TZ).startOf('month').subtract(monthsAgo, 'months').format('YYYY-MM'),
            generatedAt: new Date(), txCountSnapshot: 1, anomalyCount,
        });
        await row(1, 4);
        expect(byId(await getNudges(cookie), 'ml_anomaly')).to.equal(undefined);
        await row(0, 2);
        expect(byId(await getNudges(cookie), 'ml_anomaly').title).to.contain('2 unusual');
    });

    it('names a one-off purchase as the reason its category is high, not the month', async () => {
        const { cookie, userId } = await register('oneoff');
        for (const monthsAgo of [1, 2, 3]) await log(userId, 'expense', 100, 'fashion', monthsAgo);
        await log(userId, 'expense', 900, 'rent');
        await log(userId, 'expense', 400, 'fashion');

        const nudge = byId(await getNudges(cookie), 'overspend_fashion');
        expect(nudge.title).to.equal('One fashion purchase put fashion above its usual');
        expect(nudge.body).to.not.contain('this month above');
    });
});
