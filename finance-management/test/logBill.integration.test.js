// Logging a detected bill under the name and amount the card shows must clear its missing alert.
const chai = require('chai');
const chaiHttp = require('chai-http');
const { expect } = require('chai');
const moment = require('moment-timezone');
const server = require('./server');

chai.use(chaiHttp);

const TZ = 'Asia/Jakarta';

describe('Logging a detected bill', () => {
    let cookie;

    const add = (description, amount, category, when) => chai.request(server)
        .post('/api/transaction').set('Cookie', cookie)
        .send({ description, amount, category, type: 'expense', currency: 'usd', transaction_timezone: TZ, time: when.format('YYYY-MM-DD HH:mm:ss') });

    const recurring = async () => {
        const res = await chai.request(server).get(`/api/transaction/recurring?tz=${TZ}`).set('Cookie', cookie);
        expect(res).to.have.status(200);
        return res.body.data;
    };

    beforeEach(async () => {
        const creds = { name: 'Biller', username: 'biller', email: 'biller@example.com', password: 'password123' };
        await chai.request(server).post('/api/auth/register').send(creds);
        const login = await chai.request(server).post('/api/auth/login').send({ username: creds.username, password: creds.password });
        cookie = login.headers['set-cookie'];
    });

    it('clears the missing alert, cents included', async () => {
        for (const daysAgo of [135, 105, 75, 45]) {
            await add('City Water #4821', 15.99, 'electricity', moment.tz(TZ).subtract(daysAgo, 'days'));
        }
        const missing = (await recurring()).alerts.find(a => a.type === 'missing');
        expect(missing.expected).to.equal(15.99);

        const shown = missing.merchant.charAt(0).toUpperCase() + missing.merchant.slice(1);
        const saved = await add(shown, missing.expected, missing.category, moment.tz(TZ));
        expect(saved).to.have.status(201);

        const after = await recurring();
        expect(after.alerts.filter(a => a.type === 'missing')).to.have.length(0);
        expect(after.recurring[0].occurrences).to.equal(5);
    });
});
