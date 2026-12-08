const chai = require('chai');
const chaiHttp = require('chai-http');
const { expect } = require('chai');
const moment = require('moment-timezone');
const server = require('./server');

const MLInsight = require('../models/mlinsight.model');

chai.use(chaiHttp);

const TZ = 'Asia/Jakarta';
const CREDS = {
    name: 'Refresh User',
    username: 'refreshuser',
    email: 'refresh@example.com',
    password: 'password123',
};

// A value the analyzer cannot produce from the seeded ledger, so seeing it back
// means the response came from the cache rather than a fresh run.
const CACHE_MARKER = 999999;

describe('ML insights refresh', () => {
    let authCookie, userId;

    beforeEach(async () => {
        await chai.request(server).post('/api/auth/register').send(CREDS);
        const login = await chai.request(server).post('/api/auth/login')
            .send({ identifier: CREDS.email, password: CREDS.password });
        authCookie = login.headers['set-cookie'];
        userId = login.body.data.user.id;
    });

    const addTransaction = () => chai.request(server)
        .post('/api/transaction').set('Cookie', authCookie).send({
            description: 'Lunch', amount: 25, category: 'food', type: 'expense',
            time: moment().tz(TZ).format('YYYY-MM-DD HH:mm:ss'),
            currency: 'usd', transaction_timezone: TZ,
        });

    const refresh = () => chai.request(server)
        .post(`/api/transaction/ml-insights/refresh?tz=${encodeURIComponent(TZ)}`)
        .set('Cookie', authCookie);

    // txCountSnapshot matching the real count is exactly the state in which the old
    // code served the cache back without rerunning anything.
    const seedCache = (yearMonth, txCount) => MLInsight.create({
        user: userId,
        yearMonth,
        generatedAt: moment().subtract(16, 'hours').toDate(),
        txCountSnapshot: txCount,
        anomalies: [],
        anomalyCount: 0,
        forecast: { available: true, forecast: CACHE_MARKER, spent_so_far: CACHE_MARKER },
    });

    it('reruns the analyzer when the transaction count has not moved', async () => {
        await addTransaction();
        const yearMonth = moment().tz(TZ).format('YYYY-MM');
        await seedCache(yearMonth, 1);

        const res = await refresh();

        expect(res).to.have.status(200);
        expect(res.body.data.fromCache).to.equal(false);
        expect(res.body.data.forecast.forecast).to.not.equal(CACHE_MARKER);
    });

    it('overwrites the stored cache rather than leaving the old reading', async () => {
        await addTransaction();
        const yearMonth = moment().tz(TZ).format('YYYY-MM');
        await seedCache(yearMonth, 1);

        await refresh();

        const stored = await MLInsight.findOne({ user: userId, yearMonth }).lean();
        expect(stored.forecast.forecast).to.not.equal(CACHE_MARKER);
        expect(moment(stored.generatedAt).isAfter(moment().subtract(1, 'minute'))).to.equal(true);
    });

    it('moves the generated-at stamp on a second refresh with no data change', async () => {
        await addTransaction();

        const first = await refresh();
        const firstStamp = first.body.data.generatedAt;
        await new Promise((r) => setTimeout(r, 15));
        const second = await refresh();

        expect(second.body.data.fromCache).to.equal(false);
        expect(new Date(second.body.data.generatedAt).getTime())
            .to.be.greaterThan(new Date(firstStamp).getTime());
    });
});
