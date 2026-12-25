// The starting balance is money the user already had: part of the balance, never income.
const chai = require('chai');
const chaiHttp = require('chai-http');
const { expect } = require('chai');
const moment = require('moment-timezone');
const server = require('./server');
const Balance = require('../models/balance.model');
const Transaction = require('../models/transaction.model');

chai.use(chaiHttp);

const TZ = 'Asia/Jakarta';

describe('Starting balance', () => {
    let cookie;
    let userId;

    const signUp = async (username) => {
        await chai.request(server).post('/api/auth/register')
            .send({ name: username, username, email: `${username}@example.com`, password: 'password123' });
        const login = await chai.request(server).post('/api/auth/login').send({ username, password: 'password123' });
        return { cookie: login.headers['set-cookie'], userId: login.body.data.user.id };
    };
    const set = (amount, as = cookie) => chai.request(server).put('/api/profile/balance').set('Cookie', as).send({ amount });
    const add = (type, amount) => chai.request(server).post('/api/transaction').set('Cookie', cookie).send({
        description: 'Entry', amount, type, category: 'food', currency: 'usd', transaction_timezone: TZ,
        time: moment.tz(TZ).format('YYYY-MM-DD HH:mm:ss'),
    });
    const dashboard = async () => (await chai.request(server)
        .get(`/api/transaction?tz=${TZ}&month=${moment.tz(TZ).format('YYYY-MM')}`).set('Cookie', cookie)).body.data;

    beforeEach(async () => { ({ cookie, userId } = await signUp('starter')); });

    it('shows in the balance and nowhere else', async () => {
        expect(await set(2000)).to.have.status(200);
        const data = await dashboard();
        expect(data.balance.amount).to.equal(2000);
        expect(data.total).to.equal(0);
        expect(data.monthlyIncome).to.equal(0);
        const windfall = await chai.request(server).get('/api/recommendations/windfall').set('Cookie', cookie);
        expect(windfall).to.have.status(200);
        expect(JSON.stringify(windfall.body)).not.to.contain('2000');

        await add('expense', 50);
        expect((await dashboard()).balance.amount).to.equal(1950);
    });

    it('corrects the balance without a transaction, and a reconcile keeps the correction', async () => {
        await add('income', 500);
        await add('expense', 50);
        await set(1900);
        expect(await Transaction.countDocuments({ user: userId })).to.equal(2);
        expect((await dashboard()).balance.amount).to.equal(1900);

        await Balance.updateOne({ user: userId }, { $inc: { amount: 77 } });
        const res = await chai.request(server).post('/api/profile/reconcile-balance').set('Cookie', cookie);
        expect(res.body.data.amount).to.equal(1900);
        expect((await dashboard()).balance.amount).to.equal(1900);
    });

    it('absorbs earlier drift instead of carrying it forward', async () => {
        await add('income', 500);
        await Balance.updateOne({ user: userId }, { $inc: { amount: 40 } });
        await set(600);
        expect((await Balance.findOne({ user: userId }).lean()).starting).to.equal(100);
    });

    it('refuses anything but a sane number, and accepts an overdrawn account', async () => {
        for (const bad of ['5', null, { $gt: 0 }, 1e16, undefined]) expect(await set(bad)).to.have.status(400);
        expect(await set(-20)).to.have.status(200);
        expect((await dashboard()).balance.amount).to.equal(-20);
    });

    it('touches only the caller, and needs a login', async () => {
        const other = await signUp('bystander');
        await set(900);
        expect((await Balance.findOne({ user: other.userId }).lean()).amount).to.equal(0);
        expect(await chai.request(server).put('/api/profile/balance').send({ amount: 5 })).to.have.status(401);
    });
});
