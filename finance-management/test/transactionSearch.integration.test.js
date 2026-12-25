// scope=all widens the transaction list to every month without touching the monthly totals.
const chai = require('chai');
const chaiHttp = require('chai-http');
const { expect } = require('chai');
const server = require('./server');

chai.use(chaiHttp);

const TZ = 'Asia/Jakarta';

const signUp = async (username) => {
    const creds = { name: username, username, email: `${username}@example.com`, password: 'password123' };
    await chai.request(server).post('/api/auth/register').send(creds);
    const login = await chai.request(server).post('/api/auth/login').send({ username, password: creds.password });
    return login.headers['set-cookie'];
};

const add = (cookie, description, time, amount = 10) => chai.request(server)
    .post('/api/transaction').set('Cookie', cookie)
    .send({ description, amount, category: 'home', type: 'expense', time, currency: 'usd', transaction_timezone: TZ });

const list = async (cookie, query) => {
    const res = await chai.request(server).get(`/api/transaction?tz=${TZ}&${query}`).set('Cookie', cookie);
    expect(res).to.have.status(200);
    return res.body.data;
};

describe('Searching transactions across months', () => {
    let cookie;

    beforeEach(async () => {
        cookie = await signUp('searcher');
        await add(cookie, 'Plumber visit', '2026-01-10 10:00:00');
        await add(cookie, 'Plumber deposit', '2025-11-05 10:00:00');
        await add(cookie, 'Lunch', '2026-06-02 10:00:00', 25);
    });

    it('finds earlier months newest first and keeps the totals of the selected month', async () => {
        const data = await list(cookie, 'month=2026-06&search=plumber&scope=all');
        expect(data.transactions.map(t => t.description)).to.deep.equal(['Plumber visit', 'Plumber deposit']);
        expect(data.monthlyExpense).to.equal(25);
    });

    it('stays inside the month without the scope', async () => {
        const data = await list(cookie, 'month=2026-06&search=plumber');
        expect(data.transactions).to.have.length(0);
        expect(data.monthlyExpense).to.equal(25);
    });

    it('pages through the whole result set', async () => {
        const second = await list(cookie, 'month=2026-06&search=plumber&scope=all&limit=1&page=2');
        expect(second.transactions.map(t => t.description)).to.deep.equal(['Plumber deposit']);
        expect(second.totalPages).to.equal(2);
    });

    it('never returns another user\'s rows', async () => {
        const other = await signUp('someoneelse');
        const data = await list(other, 'month=2026-06&search=plumber&scope=all');
        expect(data.transactions).to.have.length(0);
    });
});
