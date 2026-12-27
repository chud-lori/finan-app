const chai = require('chai');
const chaiHttp = require('chai-http');
const { expect } = require('chai');
const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server');
const server = require('./server');
const { drainBackgroundJobs } = require('../helpers/backgroundJobs');
const Balance = require('../models/balance.model');
const Category = require('../models/category.model');
const MLInsight = require('../models/mlinsight.model');
const Snapshot = require('../models/snapshot.model');
const Transaction = require('../models/transaction.model');

chai.use(chaiHttp);

const CREDS = { name: 'editor', username: 'editor', email: 'editor@example.com', password: 'password123' };

const signIn = async () => {
    await chai.request(server).post('/api/auth/register').send(CREDS);
    const login = await chai.request(server).post('/api/auth/login')
        .send({ username: CREDS.username, password: CREDS.password });
    const cookie = login.headers['set-cookie'];
    return {
        user: login.body.data.user.id,
        add: async (over = {}) => {
            const res = await chai.request(server).post('/api/transaction').set('Cookie', cookie).send({
                description: 'Entry', amount: 10, type: 'expense', category: 'food', currency: 'usd',
                time: '2026-03-15 12:00:00', transaction_timezone: 'UTC', ...over,
            });
            expect(res).to.have.status(201);
            await drainBackgroundJobs();
            return res.body.data.transaction.id;
        },
        patch: (id, body) => chai.request(server).patch(`/api/transaction/${id}`).set('Cookie', cookie).send(body),
    };
};

const balanceOf = async (user) => (await Balance.findOne({ user }).lean()).amount;

const editsInParallel = async ({ user, add, patch }) => {
    const id = await add();
    for (const pair of [[20, 20], [30, 40], [50, 60], [70, 15]]) {
        const results = await Promise.all(pair.map(amount => patch(id, { amount })));
        expect(results.map(r => r.status)).to.deep.equal([200, 200]);
        const saved = await Transaction.findById(id).lean();
        expect(pair).to.include(saved.amount);
        expect(await balanceOf(user), `after editing to ${pair}`).to.equal(-saved.amount);
    }
};

describe('Editing a transaction', () => {
    let session;
    beforeEach(async () => { session = await signIn(); });

    for (const [type, before, after] of [['income', 10, 25], ['expense', -10, -25]]) {
        it(`moves the balance by the difference when an ${type} amount changes`, async () => {
            const id = await session.add({ type });
            expect(await balanceOf(session.user)).to.equal(before);

            const res = await session.patch(id, { amount: 25 });

            expect(res).to.have.status(200);
            const saved = await Transaction.findById(id).lean();
            expect(res.body.data.transaction).to.deep.equal(JSON.parse(JSON.stringify(saved)));
            expect(saved.amount).to.equal(25);
            expect(saved.updatedAt).to.be.greaterThan(saved.createdAt);
            expect(await balanceOf(session.user)).to.equal(after);
        });
    }

    it('refreshes both months, and drops their saved forecasts, when the date moves to another one', async () => {
        const id = await session.add();
        await MLInsight.collection.insertMany(['2026-02', '2026-03', '2026-04'].map(yearMonth => ({ user: new mongoose.Types.ObjectId(session.user), yearMonth })));

        const res = await session.patch(id, { time: '2026-04-10 12:00:00' });
        await drainBackgroundJobs();

        expect(res).to.have.status(200);
        const march = await Snapshot.findOne({ user: session.user, yearMonth: '2026-03' }).lean();
        const april = await Snapshot.findOne({ user: session.user, yearMonth: '2026-04' }).lean();
        expect(march.expense).to.equal(0);
        expect(april.expense).to.equal(10);
        expect((await MLInsight.find({ user: session.user }).lean()).map(i => i.yearMonth)).to.deep.equal(['2026-02']);
        expect(await balanceOf(session.user)).to.equal(-10);
    });

    it('moves the spend to the new category and leaves the balance alone', async () => {
        await session.add({ category: 'transport' });
        const id = await session.add();

        const res = await session.patch(id, { category: 'Transport' });
        await drainBackgroundJobs();

        expect(res).to.have.status(200);
        expect(res.body.data.transaction.category).to.equal('transport');
        const march = await Snapshot.findOne({ user: session.user, yearMonth: '2026-03' }).lean();
        expect(march.byCategory.map(c => [c.category, c.total])).to.deep.equal([['transport', 20]]);
        expect(await balanceOf(session.user)).to.equal(-20);
    });

    it('keeps the balance equal to the ledger under parallel edits without transactions', () => editsInParallel(session));

    it('refreshes the month an overlapping edit had moved the entry to', async () => {
        const id = await session.add();
        const real = Category.findOne;
        // Runs a whole second edit after the first one has read the entry.
        Category.findOne = function (...args) {
            Category.findOne = real;
            return { lean: async () => {
                await session.patch(id, { time: '2026-04-10 12:00:00' });
                await drainBackgroundJobs();
                return real.apply(this, args).lean();
            } };
        };
        try {
            await session.patch(id, { category: 'food', time: '2026-05-10 12:00:00' });
        } finally {
            Category.findOne = real;
        }
        await drainBackgroundJobs();

        const spent = await Snapshot.find({ user: session.user, expense: { $gt: 0 } }).lean();
        expect(spent.map(s => s.yearMonth)).to.deep.equal(['2026-05']);
    });
});

describe('Editing a transaction on a replica set', () => {
    let replicaSet;
    let suiteUri;

    before(async function () {
        this.timeout(60000);
        await drainBackgroundJobs();
        const { host, port, name } = mongoose.connection;
        suiteUri = `mongodb://${host}:${port}/${name}`;
        replicaSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
        await mongoose.disconnect();
        await mongoose.connect(replicaSet.getUri());
    });

    after(async () => {
        await drainBackgroundJobs();
        await mongoose.disconnect();
        await mongoose.connect(suiteUri);
        await replicaSet.stop();
    });

    it('keeps the balance equal to the ledger under parallel edits', async () => editsInParallel(await signIn()));
});
