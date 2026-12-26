const chai = require('chai');
const chaiHttp = require('chai-http');
const { expect } = require('chai');
const moment = require('moment');
const server = require('./server');

const Transaction = require('../models/transaction.model');

chai.use(chaiHttp);

const register = async (name) => {
    const creds = { name, username: name, email: `${name}@example.com`, password: 'password123' };
    await chai.request(server).post('/api/auth/register').send(creds);
    const login = await chai.request(server)
        .post('/api/auth/login')
        .send({ username: creds.username, password: creds.password });
    return { cookie: login.headers['set-cookie'], userId: login.body.data.user.id };
};

const comingBack = async (cookie) => {
    const res = await chai.request(server).get('/api/recommendations').set('Cookie', cookie);
    expect(res).to.have.status(200);
    return res.body.data.recommendations.find(r => r.id === 'no_activity');
};

const entry = { description: 'Lunch', amount: 10, category: 'food', type: 'expense', currency: 'usd', transaction_timezone: 'UTC' };

describe('Coming-back nudge', () => {
    it('welcomes someone back without blame, and adding an entry removes it', async () => {
        const { cookie, userId } = await register('comingback');
        await Transaction.create({ ...entry, user: userId, time: moment().subtract(10, 'days').toDate() });

        const nudge = await comingBack(cookie);
        expect(nudge.title).to.equal('Welcome back');
        expect(`${nudge.title} ${nudge.body}`).to.not.match(/streak|no activity|on track|missed/i);
        expect(nudge.cta.href).to.equal('/add');

        const added = await chai.request(server).post('/api/transaction').set('Cookie', cookie)
            .send({ ...entry, time: moment.utc().format('YYYY-MM-DDTHH:mm:ss') });
        expect(added).to.have.status(201);
        expect(await comingBack(cookie)).to.equal(undefined);
    });

    it('stays away from someone who has never added an entry', async () => {
        const { cookie } = await register('brandnew');
        expect(await comingBack(cookie)).to.equal(undefined);
    });

    it('stays away from someone who added an entry this week', async () => {
        const { cookie, userId } = await register('thisweek');
        await Transaction.create({ ...entry, user: userId, time: moment().subtract(3, 'days').toDate() });
        expect(await comingBack(cookie)).to.equal(undefined);
    });
});
