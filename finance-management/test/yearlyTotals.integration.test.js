// Yearly totals follow each entry's own timezone, and suggestions follow recent habits.
const chai = require('chai');
const chaiHttp = require('chai-http');
const { expect } = require('chai');
const moment = require('moment-timezone');
const mongoose = require('mongoose');
const server = require('./server');
const Transaction = require('../models/transaction.model');
const { toCents } = require('../helpers/toCents');

chai.use(chaiHttp);

describe('Yearly totals and suggestions', () => {
    let cookie;
    let user;

    beforeEach(async () => {
        const creds = { name: 'Years', username: 'years', email: 'years@example.com', password: 'password123' };
        await chai.request(server).post('/api/auth/register').send(creds);
        const login = await chai.request(server).post('/api/auth/login').send({ username: creds.username, password: creds.password });
        cookie = login.headers['set-cookie'];
        user = login.body.data.user.id;
    });

    const read = async (path) => (await chai.request(server).get(path).set('Cookie', cookie)).body.data;
    // Straight into the collection, because older rows can hold a zone the API would refuse now.
    const insert = (rows) => Transaction.collection.insertMany(rows.map(row => ({
        user: new mongoose.Types.ObjectId(user), description: 'Entry', category: 'food', type: 'expense', currency: 'usd', ...row,
    })));

    it('adds up to what every row says on its own clock', async () => {
        const zones = ['Asia/Jakarta', 'America/Los_Angeles', 'Pacific/Kiritimati', 'UTC', 'asia/tokyo', '', null, undefined];
        const rows = [];
        for (let year = 2022; year <= 2026; year++) {
            for (let hour = -30; hour <= 30; hour++) {
                rows.push({
                    time: new Date(Date.UTC(year, 0, 1, hour, 30)),
                    transaction_timezone: zones[(hour + 30) % zones.length],
                    type: hour % 4 === 0 ? 'income' : 'expense',
                    amount: ((hour + 40) * 7 + year) / 100,
                });
            }
        }
        await insert(rows);

        for (const userTz of ['Asia/Jakarta', 'America/New_York']) {
            const expected = {};
            for (const row of rows) {
                const year = moment(row.time).tz(row.transaction_timezone || userTz).year();
                expected[year] ??= { year, income: 0, expense: 0 };
                expected[year][row.type] += row.amount;
            }
            const data = await read(`/api/transaction/analytics?year=2026&tz=${userTz}`);
            expect(data.yearly).to.deep.equal(Object.values(expected)
                .map(y => ({ ...y, income: toCents(y.income), expense: toCents(y.expense) })));
            expect(data.availableYears).to.deep.equal(Object.keys(expected).map(Number));
        }
    });

    it('has no years before the first entry', async () => {
        const data = await read('/api/transaction/analytics?year=2026&tz=UTC');
        expect(data.yearly).to.deep.equal([]);
        expect(data.availableYears).to.deep.equal([]);
    });

    it('suggests from the last 180 days, however much came before', async () => {
        const daysAgo = (days) => new Date(Date.now() - days * 86_400_000);
        await insert([
            ...Array.from({ length: 20 }, () => ({ category: 'old habit', amount: 5, time: daysAgo(200), transaction_timezone: 'UTC' })),
            { category: 'new habit', amount: 5, time: daysAgo(170), transaction_timezone: 'UTC' },
        ]);
        const { suggestions } = await read('/api/transaction/category/suggestions?hour=12&type=expense');
        expect(suggestions).to.deep.equal(['new habit']);
    });
});
