const chai = require('chai');
const chaiHttp = require('chai-http');
const { expect } = require('chai');
const moment = require('moment-timezone');
const server = require('./server');
const User = require('../models/user.model');
const Balance = require('../models/balance.model');
const Transaction = require('../models/transaction.model');
const Category = require('../models/category.model');
const NetWorth = require('../models/netWorth.model');

chai.use(chaiHttp);

describe('Transaction Integration Tests', () => {
    let authCookie;
    let userId;
    let testUser;
    let testTransaction;

    beforeEach(async () => {
        testUser = {
            name: 'Test User',
            username: 'testuser',
            email: 'test@example.com',
            password: 'password123'
        };

        testTransaction = {
            description: 'Test transaction',
            amount: 100000,
            category: 'Food & Dining',
            type: 'expense',
            time: '1/15/2025 10:30:00',
            transaction_timezone: 'Asia/Jakarta',
            currency: 'IDR'
        };

        await chai.request(server)
            .post('/api/auth/register')
            .send(testUser);

        const loginRes = await chai.request(server)
            .post('/api/auth/login')
            .send({
                username: testUser.username,
                password: testUser.password
            });

        authCookie = loginRes.headers['set-cookie'];
        userId = loginRes.body.data.user.id;

        await Category.create({ user: userId, name: 'Food & Dining' });
        await Category.create({ user: userId, name: 'Transportation' });
        await Category.create({ user: userId, name: 'Entertainment' });
    });

    describe('POST /api/transaction', () => {
        it('should create a new transaction successfully', async () => {
            const res = await chai.request(server)
                .post('/api/transaction')
                .set('Cookie', authCookie)
                .send(testTransaction);

            expect(res).to.have.status(201);
            expect(res.body).to.have.property('status', 1);
            expect(res.body).to.have.property('message', 'Transaction created successfully');
            expect(res.body.data).to.have.property('transaction');
            expect(res.body.data).to.have.property('balance');
            expect(res.body.data.transaction).to.have.property('description', testTransaction.description);
            expect(res.body.data.transaction).to.have.property('amount', testTransaction.amount);
            expect(res.body.data.transaction).to.have.property('type', testTransaction.type);
        });

        it('should update balance for expense transaction', async () => {
            const initialBalance = await Balance.findOne({ user: userId });
            const initialAmount = initialBalance.amount;

            const res = await chai.request(server)
                .post('/api/transaction')
                .set('Cookie', authCookie)
                .send(testTransaction);

            expect(res).to.have.status(201);
            expect(res.body.data.balance.amount).to.equal(initialAmount - testTransaction.amount);
        });

        it('should update balance for income transaction', async () => {
            const incomeTransaction = { ...testTransaction, type: 'income' };
            const initialBalance = await Balance.findOne({ user: userId });
            const initialAmount = initialBalance.amount;

            const res = await chai.request(server)
                .post('/api/transaction')
                .set('Cookie', authCookie)
                .send(incomeTransaction);

            expect(res).to.have.status(201);
            expect(res.body.data.balance.amount).to.equal(initialAmount + incomeTransaction.amount);
        });

        it('should auto-create a new category if it does not exist', async () => {
            const newCategoryTransaction = { ...testTransaction, category: 'Brand New Category' };

            const res = await chai.request(server)
                .post('/api/transaction')
                .set('Cookie', authCookie)
                .send(newCategoryTransaction);

            expect(res).to.have.status(201);
            expect(res.body.data.transaction).to.have.property('category', 'brand new category');
        });

        it('should return 400 for validation errors', async () => {
            const invalidTransaction = {
                description: '',
                amount: -100,
                category: 'Food & Dining',
                type: 'invalid',
                time: 'invalid-time',
                transaction_timezone: 'Asia/Jakarta'
            };

            const res = await chai.request(server)
                .post('/api/transaction')
                .set('Cookie', authCookie)
                .send(invalidTransaction);

            expect(res).to.have.status(422);
            expect(res.body).to.have.property('status', 0);
        });

        it('should return 401 for unauthorized access', async () => {
            const res = await chai.request(server)
                .post('/api/transaction')
                .send(testTransaction);

            expect(res).to.have.status(401);
        });
    });

    describe('GET /api/transaction/category', () => {
        it('should return all categories', async () => {
            const res = await chai.request(server)
                .get('/api/transaction/category')
                .set('Cookie', authCookie);

            expect(res).to.have.status(200);
            expect(res.body).to.have.property('status', 1);
            expect(res.body).to.have.property('message', 'Categories retrieved');
            expect(res.body.data).to.have.property('categories');
            expect(res.body.data.categories).to.be.an('array');
            expect(res.body.data.categories).to.include('Food & Dining');
        });

        it('should filter categories by search term', async () => {
            const res = await chai.request(server)
                .get('/api/transaction/category?search=food')
                .set('Cookie', authCookie);

            expect(res).to.have.status(200);
            expect(res.body.data.categories).to.include('Food & Dining');
        });

        it('should return 401 for unauthorized access', async () => {
            const res = await chai.request(server)
                .get('/api/transaction/category');

            expect(res).to.have.status(401);
        });
    });

    describe('POST /api/transaction/category', () => {
        it('should seed categories successfully', async () => {
            await Category.deleteMany({});

            const res = await chai.request(server)
                .post('/api/transaction/category')
                .set('Cookie', authCookie);

            expect(res).to.have.status(200);
            expect(res.body).to.have.property('status', 1);
            expect(res.body).to.have.property('message', 'Categories seeded successfully');
            expect(res.body.data).to.have.property('categories');
            expect(res.body.data.categories).to.be.an('array');
        });

        it('should return 401 for unauthorized access', async () => {
            const res = await chai.request(server)
                .post('/api/transaction/category');

            expect(res).to.have.status(401);
        });
    });

    describe('GET /api/transaction/{type}', () => {
        beforeEach(async () => {
            await Transaction.create([
                { user: userId, description: 'Food', amount: 50000, category: 'Food & Dining', type: 'expense', currency: 'IDR', time: new Date(), transaction_timezone: 'Asia/Jakarta' },
                { user: userId, description: 'Salary', amount: 1000000, category: 'Income', type: 'income', currency: 'IDR', time: new Date(), transaction_timezone: 'Asia/Jakarta' }
            ]);
        });

        it('should return all transactions when no type specified', async () => {
            const res = await chai.request(server)
                .get('/api/transaction')
                .set('Cookie', authCookie);

            expect(res).to.have.status(200);
            expect(res.body).to.have.property('status', 1);
            expect(res.body.data).to.have.property('transactions');
            expect(res.body.data).to.have.property('balance');
            expect(res.body.data.transactions).to.be.an('array');
        });

        it('should return only expense transactions', async () => {
            const res = await chai.request(server)
                .get('/api/transaction/expense')
                .set('Cookie', authCookie);

            expect(res).to.have.status(200);
            expect(res.body.data.transactions).to.be.an('array');
            res.body.data.transactions.forEach(transaction => {
                expect(transaction.type).to.equal('expense');
            });
        });

        it('should return only income transactions', async () => {
            const res = await chai.request(server)
                .get('/api/transaction/income')
                .set('Cookie', authCookie);

            expect(res).to.have.status(200);
            expect(res.body.data.transactions).to.be.an('array');
            res.body.data.transactions.forEach(transaction => {
                expect(transaction.type).to.equal('income');
            });
        });

        it('should return 404 for invalid type', async () => {
            const res = await chai.request(server)
                .get('/api/transaction/invalid')
                .set('Cookie', authCookie);

            expect(res).to.have.status(404);
        });

        it('should return 401 for unauthorized access', async () => {
            const res = await chai.request(server)
                .get('/api/transaction');

            expect(res).to.have.status(401);
        });
    });

    describe('DELETE /api/transaction/{id}', () => {
        let transactionId;

        beforeEach(async () => {
            const transaction = await Transaction.create({
                user: userId,
                description: 'Test transaction',
                amount: 100000,
                category: 'Food & Dining',
                type: 'expense',
                currency: 'IDR',
                time: new Date(),
                transaction_timezone: 'Asia/Jakarta'
            });
            transactionId = transaction._id;
        });

        it('should delete transaction successfully', async () => {
            const res = await chai.request(server)
                .delete(`/api/transaction/${transactionId}`)
                .set('Cookie', authCookie);

            expect(res).to.have.status(200);
            expect(res.body).to.have.property('status', 1);
            expect(res.body).to.have.property('message', 'Transaction deleted successfully');
            expect(res.body.data).to.have.property('description', 'Test transaction');
        });

        it('should update balance when deleting expense transaction', async () => {
            const initialBalance = await Balance.findOne({ user: userId });
            const initialAmount = initialBalance.amount;

            const res = await chai.request(server)
                .delete(`/api/transaction/${transactionId}`)
                .set('Cookie', authCookie);

            expect(res).to.have.status(200);

            const updatedBalance = await Balance.findOne({ user: userId });
            expect(updatedBalance.amount).to.equal(initialAmount + 100000);
        });

        it('should return 401 for unauthorized access', async () => {
            const res = await chai.request(server)
                .delete(`/api/transaction/${transactionId}`);

            expect(res).to.have.status(401);
        });
    });

    describe('POST /api/transaction/recommendation', () => {
        beforeEach(async () => {
            // Recent, but never earlier than the 1st: the verdict reads month-to-date
            // spend, so a seed in the previous month is invisible to it.
            const recent = new Date();
            recent.setDate(Math.max(recent.getDate() - 7, 1));

            await Transaction.create({
                user: userId,
                description: 'Recent expense',
                amount: 200000,
                category: 'Food & Dining',
                type: 'expense',
                currency: 'IDR',
                time: recent,
                transaction_timezone: 'Asia/Jakarta'
            });
        });

        it('rejects a spend amount that is negative or not a number', async () => {
            for (const spend of [-500000, 'abc', undefined, null, '', true, [5]]) {
                const res = await chai.request(server)
                    .post('/api/transaction/recommendation')
                    .set('Cookie', authCookie)
                    .send({ monthly: 10000000, spend });
                expect(res).to.have.status(400);
            }
        });

        it('no longer accepts amounts in the address', async () => {
            const res = await chai.request(server)
                .get('/api/transaction/recommendation/1000/50')
                .set('Cookie', authCookie);
            expect(res).to.have.status(404);
        });

        it('says the purchase comes from savings when cash covers what the budget will not', async () => {
            await NetWorth.create({
                user: userId,
                assets: [{ label: 'Savings', amount: 50000000, type: 'cash' }],
                liabilities: [],
            });

            const res = await chai.request(server)
                .post('/api/transaction/recommendation')
                .set('Cookie', authCookie)
                .send({ monthly: 1000000, spend: 20000000 });

            expect(res.body.data.verdict).to.equal('from_savings');
            expect(res.body.data.cashOnHand).to.equal(50000000);
            expect(res.body.data.canAfford).to.equal(1);
        });

        it('names the emergency fund when only the safety net would cover it', async () => {
            await NetWorth.create({
                user: userId,
                assets: [
                    { label: 'Savings', amount: 1000000, type: 'cash' },
                    { label: 'Safety net', amount: 30000000, type: 'emergency_fund' },
                ],
                liabilities: [],
            });

            const res = await chai.request(server)
                .post('/api/transaction/recommendation')
                .set('Cookie', authCookie)
                .send({ monthly: 1000000, spend: 20000000 });

            expect(res.body.data.verdict).to.equal('uses_emergency_fund');
            expect(res.body.data.canAfford).to.equal(0);
        });

        it('reads cash from Balance when the net worth records no cash row', async () => {
            await Balance.updateOne({ user: userId }, { $set: { amount: 50000000 } });
            await NetWorth.create({
                user: userId,
                assets: [{ label: 'Safety net', amount: 5000000, type: 'emergency_fund' }],
                liabilities: [],
            });

            const res = await chai.request(server)
                .post('/api/transaction/recommendation')
                .set('Cookie', authCookie)
                .send({ monthly: 1000000, spend: 20000000 });

            expect(res.body.data.cashOnHand).to.equal(50000000);
            expect(res.body.data.verdict).to.equal('from_savings');
        });

        it('does not add Balance to a net worth that already has a cash row', async () => {
            await Balance.updateOne({ user: userId }, { $set: { amount: 50000000 } });
            await NetWorth.create({
                user: userId,
                assets: [{ label: 'Cash balance', amount: 8000000, type: 'cash' }],
                liabilities: [],
            });

            const res = await chai.request(server)
                .post('/api/transaction/recommendation')
                .set('Cookie', authCookie)
                .send({ monthly: 1000000, spend: 20000000 });

            expect(res.body.data.cashOnHand).to.equal(8000000);
            expect(res.body.data.verdict).to.equal('not_enough');
        });

        it('compares to the cent, for the budget and for the money that covers it', async () => {
            await Transaction.deleteMany({ user: userId });
            const verdictOf = async (monthly, spend) => (await chai.request(server)
                .post('/api/transaction/recommendation')
                .set('Cookie', authCookie)
                .send({ monthly, spend })).body.data.verdict;
            await Balance.updateOne({ user: userId }, { $set: { amount: 0 } });
            expect(await verdictOf(100.5, 100.8)).to.equal('over_budget');
            expect(await verdictOf(100.5, 100.5)).to.equal('fits_budget');

            await NetWorth.create({ user: userId, assets: [
                { label: 'Wallet', amount: 0.7, type: 'cash' }, { label: 'Fund', amount: 0.1, type: 'investment' },
            ] });
            expect(await verdictOf(0.01, 0.8)).to.equal('from_investments');
        });

        it('says which cash it used, when that was saved, and what the balance is now', async () => {
            const ask = async () => (await chai.request(server)
                .post('/api/transaction/recommendation')
                .set('Cookie', authCookie)
                .send({ monthly: 1000, spend: 200 })).body.data;
            await Balance.updateOne({ user: userId }, { $set: { amount: 512.75 } });
            expect(await ask()).to.deep.include({
                cashSource: { from: 'balance', amount: 512.75, savedAt: null }, liveBalance: 512.75, cashOnHand: 512.75,
            });

            const saved = await NetWorth.create({
                user: userId,
                assets: [{ label: 'Wallet', amount: 80.1, type: 'cash' }, { label: 'Bank', amount: 0.2, type: 'cash' }],
            });
            expect(await ask()).to.deep.include({
                cashSource: { from: 'networth', amount: 80.3, savedAt: saved.updatedAt.toISOString() }, liveBalance: 512.75, cashOnHand: 80.3,
            });
        });

        it('spends investments before the emergency fund', async () => {
            await NetWorth.create({
                user: userId,
                assets: [
                    { label: 'Savings', amount: 1000000, type: 'cash' },
                    { label: 'Mutual funds', amount: 30000000, type: 'investment' },
                    { label: 'Safety net', amount: 30000000, type: 'emergency_fund' },
                ],
                liabilities: [],
            });

            const res = await chai.request(server)
                .post('/api/transaction/recommendation')
                .set('Cookie', authCookie)
                .send({ monthly: 1000000, spend: 20000000 });

            expect(res.body.data.verdict).to.equal('from_investments');
            expect(res.body.data.investments).to.equal(30000000);
            expect(res.body.data.canAfford).to.equal(1);
        });

        it('still reaches the emergency fund when investments fall short', async () => {
            await NetWorth.create({
                user: userId,
                assets: [
                    { label: 'Savings', amount: 1000000, type: 'cash' },
                    { label: 'Mutual funds', amount: 2000000, type: 'investment' },
                    { label: 'Safety net', amount: 30000000, type: 'emergency_fund' },
                ],
                liabilities: [],
            });

            const res = await chai.request(server)
                .post('/api/transaction/recommendation')
                .set('Cookie', authCookie)
                .send({ monthly: 1000000, spend: 20000000 });

            expect(res.body.data.verdict).to.equal('uses_emergency_fund');
            expect(res.body.data.canAfford).to.equal(0);
        });

        it('does not count a property as money available for a purchase', async () => {
            await NetWorth.create({
                user: userId,
                assets: [
                    { label: 'Savings', amount: 1000000, type: 'cash' },
                    { label: 'House', amount: 500000000, type: 'property' },
                ],
                liabilities: [],
            });

            const res = await chai.request(server)
                .post('/api/transaction/recommendation')
                .set('Cookie', authCookie)
                .send({ monthly: 1000000, spend: 20000000 });

            expect(res.body.data.verdict).to.equal('not_enough');
            expect(res.body.data.investments).to.equal(0);
        });

        it('falls back to the budget verdict when no balances are recorded', async () => {
            const res = await chai.request(server)
                .post('/api/transaction/recommendation')
                .set('Cookie', authCookie)
                .send({ monthly: 1000000, spend: 20000000 });

            expect(res.body.data.verdict).to.equal('over_budget');
            expect(res.body.data.knowsBalances).to.equal(false);
        });

        it('leaves savings transfers out of the burn rate', async () => {
            await Category.create({ user: userId, name: 'reksadana', type: 'expense', group: 'savings' });
            await Transaction.create({
                user: userId, description: 'Monthly transfer', amount: 5000000,
                category: 'reksadana', type: 'expense', currency: 'IDR',
                time: new Date(), transaction_timezone: 'Asia/Jakarta',
            });

            const res = await chai.request(server)
                .post('/api/transaction/recommendation')
                .set('Cookie', authCookie)
                .send({ monthly: 10000000, spend: 500000 });

            expect(res.body.data.actualSpend).to.equal(200000);
        });

        describe('on a fixed day', () => {
            const realNow = moment.now;
            const on = (day) => { moment.now = () => Date.UTC(2026, 3, day, 12); };
            const recommend = () => chai.request(server)
                .post('/api/transaction/recommendation')
                .set('Cookie', authCookie)
                .send({ monthly: 10000000, spend: 500000 });

            afterEach(() => { moment.now = realNow; });

            it('calls the projection rough until day 10', async () => {
                on(9);
                expect((await recommend()).body.data.projectionConfidence).to.equal('low');
                on(10);
                expect((await recommend()).body.data.projectionConfidence).to.equal('ok');
            });

            it('projects the month from the daily pace so far', async () => {
                on(10);
                await Transaction.create({
                    user: userId, description: 'Groceries', amount: 200000, category: 'Food & Dining',
                    type: 'expense', currency: 'IDR', time: new Date('2026-04-05T12:00:00Z'), transaction_timezone: 'UTC',
                });

                const res = await recommend();

                expect(res).to.have.status(200);
                expect(res.body.data).to.include({
                    actualSpend: 200000, dailyBurnRate: 20000, projectedTotal: 600000,
                    budgetRemaining: 9400000, canAfford: 1, verdict: 'fits_budget', velocityStatus: 'on_track',
                });
            });
        });

        it('should return 401 for unauthorized access', async () => {
            const res = await chai.request(server)
                .post('/api/transaction/recommendation')
                .send({ monthly: 10000000, spend: 500000 });

            expect(res).to.have.status(401);
        });
    });

    describe('GET /api/transaction/analytics', () => {
        beforeEach(async () => {
            await Category.updateOne({ user: userId, name: 'Food & Dining' }, { group: 'essential' });
            await Transaction.create([
                { user: userId, description: 'Groceries', amount: 300000, category: 'Food & Dining', type: 'expense', currency: 'IDR', time: new Date('2025-03-10T03:00:00Z'), transaction_timezone: 'Asia/Jakarta' },
                { user: userId, description: 'Odd one',   amount: 100000, category: 'Untracked',     type: 'expense', currency: 'IDR', time: new Date('2025-03-11T03:00:00Z'), transaction_timezone: 'Asia/Jakarta' },
            ]);
        });

        // The Money Flow view takes its middle layer from this payload rather
        // than a second request, so every category row has to carry its group.
        it('should tag each category with its group, defaulting to other', async () => {
            const res = await chai.request(server)
                .get('/api/transaction/analytics?year=2025&month=3&tz=Asia/Jakarta')
                .set('Cookie', authCookie);

            expect(res).to.have.status(200);
            const byName = Object.fromEntries(res.body.data.categories.map(c => [c.category, c]));
            expect(byName['Food & Dining'].group).to.equal('essential');
            expect(byName['Untracked'].group).to.equal('other');
        });

        it('should return 401 for unauthorized access', async () => {
            const res = await chai.request(server).get('/api/transaction/analytics');
            expect(res).to.have.status(401);
        });
    });
});
