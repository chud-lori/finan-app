const chai = require('chai');
const chaiHttp = require('chai-http');
const { expect } = require('chai');
const server = require('./server');

const Balance     = require('../models/balance.model');
const Transaction = require('../models/transaction.model');
const Category    = require('../models/category.model');
const Goal        = require('../models/goal.model');
const Budget      = require('../models/budget.model');
const GroupBudget = require('../models/groupBudget.model');
const Preference  = require('../models/preference.model');
const Snapshot    = require('../models/snapshot.model');
const MLInsight   = require('../models/mlinsight.model');
const AiUsage = require('../models/aiUsage.model');
const NetWorth    = require('../models/netWorth.model');
const NetWorthSnapshot = require('../models/netWorthSnapshot.model');
const InsightDismissal = require('../models/insightDismissal.model');
const OAuthGrant       = require('../models/oauthGrant.model');
const OAuthToken       = require('../models/oauthToken.model');
const Project          = require('../models/project.model');
const PasswordReset    = require('../models/passwordReset.model');
const EmailVerification = require('../models/emailVerification.model');
const Allocation       = require('../models/allocation.model');
const EmailReport      = require('../models/emailReport.model');
const Session          = require('../models/session.model');
const User        = require('../models/user.model');
const { drainBackgroundJobs } = require('../helpers/backgroundJobs');

chai.use(chaiHttp);

const register = async (suffix) => {
    const creds = {
        name: `Integrity ${suffix}`,
        username: `integrity${suffix}`,
        email: `integrity${suffix}@example.com`,
        password: 'password123',
    };
    await chai.request(server).post('/api/auth/register').send(creds);
    const login = await chai.request(server)
        .post('/api/auth/login')
        .send({ identifier: creds.email, password: creds.password });
    return { cookie: login.headers['set-cookie'], creds };
};

const balanceOf = async (email) => {
    const user = await User.findOne({ email });
    const bal  = await Balance.findOne({ user: user._id });
    return { userId: user._id, amount: bal.amount };
};

describe('Data integrity regressions', () => {

    describe('CSV import — balance must only count rows that saved', () => {
        // Needs a row that passes validation and then fails on the server, so a unique index rejects it.
        beforeEach(async () => {
            await Transaction.collection.createIndex(
                { description: 1 },
                { name: 'test_broken_row', unique: true, partialFilterExpression: { description: 'Broken row' } }
            );
            await Transaction.collection.insertOne({ description: 'Broken row' });
        });
        afterEach(async () => { await Transaction.collection.dropIndex('test_broken_row'); });

        it('does not move the balance for a row that fails to save', async () => {
            const { cookie, creds } = await register('csv');

            const csv = [
                'description,amount,category,type,time',
                'Valid one,100000,food,expense,2026-08-01 10:00:00',
                'Broken row,777000,food,expense,2026-08-01 11:00:00',
                'Valid two,50000,food,expense,2026-08-01 12:00:00',
            ].join('\n');

            const res = await chai.request(server)
                .post('/api/transaction/import/csv')
                .set('Cookie', cookie)
                .attach('files', Buffer.from(csv), 'import.csv');

            expect(res).to.have.status(200);
            expect(res.body.data.files[0].errors).to.have.length(1);
            expect(res.body.data.files[0].errors[0]).to.equal('Row 3: this row could not be saved, try importing the file again');

            const { userId, amount } = await balanceOf(creds.email);
            const saved  = await Transaction.find({ user: userId }).lean();
            const ledger = saved.reduce((s, t) => s + (t.type === 'income' ? t.amount : -t.amount), 0);

            expect(saved.some(t => t.description === 'Broken row')).to.equal(false);
            // The failed row must not have moved the balance.
            expect(amount).to.equal(ledger);
            expect(amount).to.equal(-150000);
        });
    });

    describe('CSV import — monthly snapshots', () => {
        it('rebuilds the snapshot of every month the file touches', async () => {
            const { cookie, creds } = await register('snap');
            const csv = [
                'description,amount,category,type,time',
                'June lunch,30,food,expense,2026-06-15 12:00:00',
                'June pay,500,salary,income,2026-06-16 12:00:00',
                'July lunch,20,food,expense,2026-07-15 12:00:00',
                'July taxi,15,transport,expense,2026-07-16 12:00:00',
                'August lunch,10,food,expense,2026-08-15 12:00:00',
            ].join('\n');

            const res = await chai.request(server)
                .post('/api/transaction/import/csv')
                .set('Cookie', cookie)
                .attach('files', Buffer.from(csv), 'import.csv');
            expect(res).to.have.status(200);
            await drainBackgroundJobs();

            const { userId } = await balanceOf(creds.email);
            const snaps = await Snapshot.find({ user: userId }).sort({ yearMonth: 1 }).lean();
            expect(snaps.map(s => [s.yearMonth, s.income, s.expense, s.txCount])).to.deep.equal([
                ['2026-06', 500, 30, 2],
                ['2026-07', 0, 35, 2],
                ['2026-08', 0, 10, 1],
            ]);
        });
    });

    describe('renameCategory — lowercase invariant', () => {
        it('stores a renamed category lowercased and does not fork on next use', async () => {
            const { cookie, creds } = await register('rename');

            await chai.request(server).post('/api/transaction').set('Cookie', cookie).send({
                description: 'Lunch', amount: 25000, category: 'food', type: 'expense',
                time: '2026-08-01 10:00:00', currency: 'idr', transaction_timezone: 'Asia/Jakarta',
            });

            const user = await User.findOne({ email: creds.email });
            const food = await Category.findOne({ user: user._id, name: 'food' });

            const renamed = await chai.request(server)
                .patch(`/api/category/${food._id}/rename`)
                .set('Cookie', cookie)
                .send({ name: 'Food & Drink' });
            expect(renamed).to.have.status(200);

            const stored = await Category.findById(food._id).lean();
            expect(stored.name).to.equal('food & drink');

            // The same name in any case must reuse the category, not upsert a second one.
            await chai.request(server).post('/api/transaction').set('Cookie', cookie).send({
                description: 'Dinner', amount: 40000, category: 'Food & Drink', type: 'expense',
                time: '2026-08-02 10:00:00', currency: 'idr', transaction_timezone: 'Asia/Jakarta',
            });

            const matches = await Category.find({
                user: user._id,
                name: { $regex: /^food & drink$/i },
            }).lean();
            expect(matches).to.have.lengthOf(1);
        });
    });

    describe('deleteAccount — "all data deleted" must be true', () => {
        it('removes every user-scoped document, not just transactions', async () => {
            const { cookie, creds } = await register('delete');
            const user = await User.findOne({ email: creds.email });
            const userId = user._id;

            await chai.request(server).post('/api/transaction').set('Cookie', cookie).send({
                description: 'Lunch', amount: 25000, category: 'food', type: 'expense',
                time: '2026-08-01 10:00:00', currency: 'idr', transaction_timezone: 'Asia/Jakarta',
            });
            await chai.request(server).post('/api/goal/add').set('Cookie', cookie)
                .send({ description: 'Emergency fund', price: 1000000 });
            await Budget.create({ user: userId, yearMonth: '2026-08', amount: 5000000 });
            await GroupBudget.create({ user: userId, group: 'discretionary', amount: 2000000 });
            await Preference.create({ user: userId, currency: 'idr' });
            // The transaction above already wrote a snapshot, so upsert rather than insert.
            await Snapshot.updateOne({ user: userId, yearMonth: '2026-08' },
                { $set: { income: 0, expense: 25000, txCount: 1, byCategory: [] } }, { upsert: true });
            await MLInsight.updateOne({ user: userId, yearMonth: '2026-08' },
                { $set: { generatedAt: new Date(), txCountSnapshot: 1 } }, { upsert: true });
            await chai.request(server).put('/api/networth').set('Cookie', cookie).send({
                assets:      [{ label: 'House', amount: 900000000, type: 'property' }],
                liabilities: [{ label: 'Mortgage', amount: 400000000, type: 'mortgage' }],
            });
            await chai.request(server).post('/api/insights/dismissals').set('Cookie', cookie)
                .send({ kind: 'category-change', subject: 'widgets', reason: 'expected' });
            // Seeded so the assertion below can actually fail: a collection that was never
            // written to reads as empty whether or not deletion covers it.
            await PasswordReset.create({
                user: userId, tokenHash: 'reset-hash', expiresAt: new Date(Date.now() + 3600000),
            });
            await EmailVerification.create({
                user: userId, tokenHash: 'verify-hash', expiresAt: new Date(Date.now() + 86400000),
            });
            const goal = await Goal.findOne({ user: userId });
            await Allocation.create({
                user: userId, source: 'surplus', sourceKey: '2026-08',
                goal: goal._id, amount: 100000,
            });
            await EmailReport.create({ user: userId, yearMonth: '2026-08' });
            await OAuthGrant.create({
                codeHash: 'grant-hash', user: userId, clientId: 'c', redirectUri: 'https://x.test/cb',
                scope: ['finan:read'], resource: 'https://x.test/mcp', codeChallenge: 'ch',
                expiresAt: new Date(Date.now() + 60000),
            });
            await OAuthToken.create({
                tokenHash: 'token-hash', type: 'access', user: userId, clientId: 'c', pairId: 'p',
                scope: ['finan:read'], resource: 'https://x.test/mcp',
                expiresAt: new Date(Date.now() + 60000),
            });

            await AiUsage.create({ user: userId, day: '2026-01-01', expiresAt: new Date(Date.now() + 60000) });

            const res = await chai.request(server)
                .delete('/api/auth/account')
                .set('Cookie', cookie)
                .send({ currentPassword: creds.password });
            expect(res).to.have.status(200);

            const leftovers = {};
            for (const [name, Model] of Object.entries({
                transaction: Transaction, category: Category, goal: Goal, budget: Budget,
                groupBudget: GroupBudget,
                preference: Preference, snapshot: Snapshot, mlinsight: MLInsight,
                networth: NetWorth, networthSnapshot: NetWorthSnapshot,
                insightDismissal: InsightDismissal,
                oauthGrant: OAuthGrant, oauthToken: OAuthToken,
                project: Project, aiUsage: AiUsage,
                passwordReset: PasswordReset, emailVerification: EmailVerification,
                allocation: Allocation, emailReport: EmailReport, session: Session,
            })) {
                leftovers[name] = await Model.countDocuments({ user: userId });
            }
            leftovers.balance = await Balance.countDocuments({ user: userId });
            leftovers.user    = await User.countDocuments({ _id: userId });

            expect(leftovers).to.deep.equal({
                transaction: 0, category: 0, goal: 0, budget: 0,
                groupBudget: 0,
                preference: 0, snapshot: 0, mlinsight: 0,
                networth: 0, networthSnapshot: 0, insightDismissal: 0,
                oauthGrant: 0, oauthToken: 0, project: 0, aiUsage: 0,
                passwordReset: 0, emailVerification: 0, allocation: 0,
                emailReport: 0, session: 0, balance: 0, user: 0,
            });
        });

        it('leaves no session behind when a sign-in lands in the middle', async () => {
            const { cookie, creds } = await register('deleterace');
            const { _id: userId } = await User.findOne({ email: creds.email });
            const deleteOne = User.deleteOne;
            User.deleteOne = async function (...args) {
                User.deleteOne = deleteOne;
                const login = await chai.request(server).post('/api/auth/login').send({ identifier: creds.email, password: creds.password });
                expect(login).to.have.status(200);
                return deleteOne.apply(User, args);
            };
            try {
                const res = await chai.request(server).delete('/api/auth/account').set('Cookie', cookie).send({ currentPassword: creds.password });
                expect(res).to.have.status(200);
            } finally {
                User.deleteOne = deleteOne;
            }
            expect(await Session.countDocuments({ user: userId })).to.equal(0);
        });
    });
});
