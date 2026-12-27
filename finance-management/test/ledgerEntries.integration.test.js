const chai = require('chai');
const chaiHttp = require('chai-http');
const { expect } = require('chai');
const server = require('./server');
const { drainBackgroundJobs } = require('../helpers/backgroundJobs');
const Category = require('../models/category.model');
const Transaction = require('../models/transaction.model');
const { findTool } = require('../services/mcp/tools');

chai.use(chaiHttp);

describe('Ledger entries', () => {
    let cookie;
    let user;

    beforeEach(async () => {
        const creds = { name: 'ledger', username: 'ledger', email: 'ledger@example.com', password: 'password123' };
        await chai.request(server).post('/api/auth/register').send(creds);
        const login = await chai.request(server).post('/api/auth/login')
            .send({ username: creds.username, password: creds.password });
        cookie = login.headers['set-cookie'];
        user = login.body.data.user.id;
    });

    const add = (over = {}) => chai.request(server).post('/api/transaction').set('Cookie', cookie).send({
        description: 'Entry', amount: 10, type: 'expense', category: 'food', currency: 'usd',
        time: '2026-03-15 12:00:00', transaction_timezone: 'UTC', ...over,
    });
    const get = (path) => chai.request(server).get(`/api/transaction${path}`).set('Cookie', cookie);
    const importRows = (rows) => chai.request(server).post('/api/transaction/import/csv').set('Cookie', cookie)
        .attach('files', Buffer.from(['Date & Time,Description,Category,Amount,Type', ...rows].join('\n')), 'rows.csv');

    describe('a category the user set to Other', () => {
        it('keeps that group when an entry is added', async () => {
            await Category.create({ user, name: 'gym', group: 'other', groupOverridden: true });

            expect(await add({ category: 'gym' })).to.have.status(201);
            await drainBackgroundJobs();

            expect((await Category.findOne({ user, name: 'gym' }).lean()).group).to.equal('other');
        });

        it('keeps that group when it is chosen while every category is being classified', async () => {
            await Category.create({ user, name: 'gym', group: 'other' });
            const real = Category.bulkWrite;
            Category.bulkWrite = async function (...args) {
                await Category.updateOne({ user, name: 'gym' }, { group: 'other', groupOverridden: true });
                return real.apply(this, args);
            };
            try {
                await chai.request(server).post('/api/category/classify-all').set('Cookie', cookie);
            } finally {
                Category.bulkWrite = real;
            }
            expect(await Category.findOne({ user, name: 'gym' }).lean()).to.include({ group: 'other', groupOverridden: true });
        });

        it('still classifies a category nobody has set', async () => {
            await Category.create({ user, name: 'gym', group: 'other' });

            await add({ category: 'gym' });
            await drainBackgroundJobs();

            expect((await Category.findOne({ user, name: 'gym' }).lean()).group).to.equal('discretionary');
        });
    });

    describe('paging', () => {
        beforeEach(async () => {
            await Transaction.insertMany(Array.from({ length: 125 }, (_, i) => ({
                user, description: `Shop ${i % 3}`, amount: 5 + (i % 2), category: 'food', currency: 'usd', type: 'expense',
                time: new Date(Date.UTC(2026, 2, 1 + (i % 4))), transaction_timezone: 'UTC',
            })));
        });

        for (const sortBy of ['time', 'amount', 'description']) {
            for (const order of ['asc', 'desc']) {
                it(`lists every entry once by ${sortBy} ${order}, ties in id order`, async () => {
                    const listed = [];
                    for (let page = 1; page <= 7; page++) {
                        const res = await get(`?sortBy=${sortBy}&order=${order}&page=${page}&limit=20`);
                        listed.push(...res.body.data.transactions);
                    }
                    const way = order === 'asc' ? 1 : -1;
                    const expected = [...listed].sort((a, b) =>
                        way * (a[sortBy] < b[sortBy] ? -1 : a[sortBy] > b[sortBy] ? 1 : a.id < b.id ? -1 : 1));
                    expect(new Set(listed.map(t => t.id)).size).to.equal(125);
                    expect(listed.map(t => t.id)).to.deep.equal(expected.map(t => t.id));
                });
            }
        }

        it('exports every entry once when many share a time', async () => {
            const times = [];
            let cursor;
            do {
                const page = await findTool('export_transactions').handler(user, { limit: 20, ...(cursor ? { cursor } : {}) });
                times.push(...page.transactions.map(t => t.time));
                cursor = page.next_cursor;
            } while (cursor);
            expect(times).to.have.length(125);
            expect(times).to.deep.equal([...times].sort());
        });

        it('reads the default order from an index, with and without a type', async () => {
            await Transaction.init();
            for (const filter of [{ user }, { user, type: 'expense' }]) {
                for (const way of [1, -1]) {
                    const plan = await Transaction.find(filter).sort({ time: way, _id: way }).limit(20).explain('executionStats');
                    expect(JSON.stringify(plan.queryPlanner.winningPlan)).to.not.include('"SORT"');
                    expect(plan.executionStats.totalDocsExamined).to.equal(20);
                }
            }
        });
    });

    describe('a refused entry', () => {
        for (const [what, over] of [
            ['time zone', { transaction_timezone: 'Nowhere/None' }],
            ['time', { time: 'not a time' }],
            ['currency', { currency: '12$' }],
            ['name, once lowercased,', { category: '\u0130'.repeat(60) }],
        ]) {
            it(`creates no category when the ${what} is not valid`, async () => {
                const before = await Category.countDocuments({ user });
                expect(await add({ category: 'brand new', ...over })).to.have.status(400);
                expect(await Category.countDocuments({ user })).to.equal(before);
            });
        }

        it('creates no category for a refused import row, and says what is wrong with it', async () => {
            const before = await Category.countDocuments({ user });

            const res = await importRows([
                '2026-01-05 10:00:00,no category,,10,expense',
                `2026-01-05 10:00:00,long category,${'c'.repeat(101)},10,expense`,
                'not a date,bad time,new one,10,expense',
                `2026-01-05 10:00:00,${'x'.repeat(501)},new two,10,expense`,
                '2026-01-05 10:00:00,good,new three,10,expense',
            ]);

            const file = res.body.data.files[0];
            expect(file).to.include({ success: 1, failed: 4 });
            expect(file.errors.slice(0, 3)).to.deep.equal([
                'Row 2: category is empty',
                'Row 3: category must be 100 characters or fewer',
                'Row 4: invalid time "not a date"',
            ]);
            expect(await Category.countDocuments({ user })).to.equal(before + 1);
            expect(await Category.countDocuments({ user, name: 'new three' })).to.equal(1);
        });
    });

    it('suggests for midnight when the hour is 0', async () => {
        const real = Date.prototype.getHours;
        Date.prototype.getHours = () => 17;
        try {
            expect((await get('/category/suggestions?hour=0')).body.data.bucket).to.equal('night');
            expect((await get('/category/suggestions')).body.data.bucket).to.equal('evening');
        } finally {
            Date.prototype.getHours = real;
        }
    });
});
