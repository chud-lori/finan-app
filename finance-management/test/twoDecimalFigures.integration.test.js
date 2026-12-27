// Figures read back from the ledger keep the cents that the entries were saved with.
const chai = require('chai');
const chaiHttp = require('chai-http');
const moment = require('moment-timezone');
const { expect } = require('chai');
const server = require('./server');
const { drainBackgroundJobs } = require('../helpers/backgroundJobs');
const { refreshSnapshot, applySnapshotDelta } = require('../helpers/snapshot');
const { findTool } = require('../services/mcp/tools');
const Snapshot = require('../models/snapshot.model');
const NetWorth = require('../models/netWorth.model');
const Goal = require('../models/goal.model');
const Category = require('../models/category.model');

chai.use(chaiHttp);

describe('Figures with two decimals', () => {
    let cookie;
    let user;
    const month = moment.utc().subtract(1, 'month').format('YYYY-MM');
    const [year, monthNumber] = month.split('-').map(Number);

    beforeEach(async () => {
        const creds = { name: 'Figures', username: 'figures', email: 'figures@example.com', password: 'password123' };
        await chai.request(server).post('/api/auth/register').send(creds);
        const login = await chai.request(server).post('/api/auth/login').send({ username: creds.username, password: creds.password });
        cookie = login.headers['set-cookie'];
        user = login.body.data.user.id;
    });

    const add = async (over) => {
        const res = await chai.request(server).post('/api/transaction').set('Cookie', cookie).send({
            description: 'Entry', type: 'expense', currency: 'USD', time: `${month}-10 12:00:00`, transaction_timezone: 'UTC', ...over,
        });
        expect(res).to.have.status(201);
        return res;
    };
    const read = async (path) => (await chai.request(server).get(path).set('Cookie', cookie)).body.data;
    const tool = (name, args) => findTool(name).handler(user, args);

    const seed = async () => {
        await add({ category: 'coffee', amount: 2.45 });
        await add({ category: 'coffee', amount: 0.1 });
        await add({ category: 'coffee', amount: 0.2 });
        await add({ category: 'bread', amount: 3.49 });
        await add({ category: 'salary', amount: 100.75, type: 'income' });
        await drainBackgroundJobs();
    };

    it('gives the same month whether it was added to or rebuilt', async () => {
        await seed();
        await refreshSnapshot(user, month, 'UTC');

        const snapshot = await Snapshot.findOne({ user, yearMonth: month }).lean();
        expect(snapshot).to.include({ income: 100.75, expense: 6.24 });
        const totals = Object.fromEntries(snapshot.byCategory.map(c => [c.category, c.total]));
        expect(totals).to.deep.equal({ coffee: 2.75, bread: 3.49 });
    });

    it('reaches the assistant tools', async () => {
        await seed();
        const [row] = (await tool('get_monthly_summary', { month })).months;
        expect(row).to.include({ income: 100.75, spent: 6.24, net: 94.51 });

        const spending = await tool('get_spending_by_category', { month });
        expect(spending.total_spent).to.equal(6.24);
        expect(spending.categories.map(c => c.total)).to.deep.equal([3.49, 2.75]);

        const exported = await tool('export_transactions', {});
        expect(exported.page_totals).to.deep.equal({ income: 100.75, expense: 6.24 });
        expect(exported.transactions.map(t => t.amount)).to.include.members([2.45, 0.1, 0.2, 3.49, 100.75]);
        expect((await tool('list_transactions', {})).transactions.map(t => t.amount)).to.include(0.1);

        await NetWorth.create({ user, assets: [{ label: 'Cash', amount: 10.3, type: 'cash' }], liabilities: [{ label: 'Card', amount: 0.1, type: 'credit_card' }] });
        expect(await tool('get_net_worth')).to.include({ assets: 10.3, liabilities: 0.1, net_worth: 10.2 });

        await Goal.create({ user, description: 'Laptop', price: 899.99, savedAmount: 12.5 });
        expect((await tool('get_goals')).goals[0]).to.include({ target: 899.99, saved: 12.5 });
    });

    it('reaches analytics', async () => {
        await seed();
        const monthly = await read(`/api/transaction/analytics?year=${year}&month=${monthNumber}&tz=UTC`);
        expect(monthly.monthStats).to.deep.equal({ income: 100.75, expense: 6.24 });
        expect(monthly.categories.map(c => c.total)).to.deep.equal([3.49, 2.75]);
        expect(monthly.yearly).to.deep.equal([{ year, income: 100.75, expense: 6.24 }]);

        const yearly = await read(`/api/transaction/analytics?year=${year}&tz=UTC`);
        expect(yearly.monthly[monthNumber - 1]).to.include({ income: 100.75, expense: 6.24 });

        expect(await read(`/api/transaction?month=${month}&tz=UTC`)).to.include({ monthlyIncome: 100.75, monthlyExpense: 6.24 });

        const explain = await read(`/api/transaction/explain?month=${month}&tz=UTC`);
        expect(explain.totalOutcome).to.equal(6.24);
        expect(explain.topCategories.map(c => c.total)).to.deep.equal([3.49, 2.75]);

        const merchants = await read(`/api/transaction/merchants?year=${year}&month=${monthNumber}&tz=UTC`);
        expect(merchants.total).to.equal(6.24);
        expect(merchants.merchants[0]).to.include({ total: 6.24, avg: 1.56 });

        const groups = await read(`/api/category/group-summary?month=${month}&tz=UTC`);
        expect(groups.total).to.equal(6.24);
    });

    it('reaches both recaps', async () => {
        await seed();
        const before = moment.utc(`${month}-01`);
        for (const back of [1, 2]) {
            await Snapshot.create({
                user, yearMonth: before.clone().subtract(back, 'month').format('YYYY-MM'),
                income: 50.5, expense: 4.25, txCount: 2, byCategory: [{ category: 'bread', total: 4.25, count: 1 }],
            });
        }
        const tile = (recap, key) => recap.tiles.find(t => t.key === key).value;
        const recap = await read(`/api/transaction/recap?month=${month}&tz=UTC`);
        expect(tile(recap, 'income')).to.equal(100.75);
        expect(tile(recap, 'expense')).to.equal(6.24);
        expect(tile(recap, 'net')).to.equal(94.51);
    });

    it('leaves what is left of a group cap exact', async () => {
        await Category.create({ user, name: 'dinner', group: 'social' });
        await add({ category: 'dinner', amount: 20.3, time: moment.utc().format('YYYY-MM-DD 00:00:00') });
        await chai.request(server).put('/api/group-budget/social').set('Cookie', cookie).send({ amount: 50.5 });
        const { groups } = await read('/api/group-budget?tz=UTC');
        expect(groups.find(g => g.group === 'social')).to.include({ spent: 20.3, remaining: 30.2 });
    });

    it('keeps whole amounts whole', async () => {
        await add({ category: 'rent', amount: 1500000 });
        await add({ category: 'food', amount: 25000 });
        await drainBackgroundJobs();
        await refreshSnapshot(user, month, 'UTC');
        const [row] = (await tool('get_monthly_summary', { month })).months;
        expect(row.spent).to.equal(1525000);
        const { categories } = await read(`/api/transaction/analytics?year=${year}&month=${monthNumber}&tz=UTC`);
        expect(categories.map(c => c.avgMonthly)).to.deep.equal([1500000, 25000]);
    });

    it('stores clean totals when entries are added one by one, even at the same moment', async () => {
        const step = (expenseDelta, category) => applySnapshotDelta(user, month, { expenseDelta, category });
        await step(0.1, 'coffee');
        await Promise.all([...Array.from({ length: 9 }, () => step(0.1, 'coffee')), step(0.2, '$tea'), step(0.1, '$tea')]);
        await applySnapshotDelta(user, month, { incomeDelta: 0.7 });
        await applySnapshotDelta(user, month, { incomeDelta: 0.1 });

        const snapshot = await Snapshot.findOne({ user, yearMonth: month }).lean();
        expect(snapshot).to.include({ income: 0.8, expense: 1.3, txCount: 14 });
        expect(snapshot.byCategory).to.have.deep.members([
            { category: 'coffee', total: 1, count: 10 }, { category: '$tea', total: 0.3, count: 2 },
        ]);
        expect(snapshot.createdAt).to.be.a('date');
        expect(snapshot.updatedAt).to.be.a('date');
    });
});
