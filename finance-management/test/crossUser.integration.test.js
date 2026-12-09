const chai = require('chai');
const chaiHttp = require('chai-http');
const { expect } = require('chai');
const server = require('./server');
const { drainBackgroundJobs } = require('../helpers/backgroundJobs');

const Balance     = require('../models/balance.model');
const Category    = require('../models/category.model');
const Goal        = require('../models/goal.model');
const Transaction = require('../models/transaction.model');

chai.use(chaiHttp);

const TZ = 'Asia/Jakarta';

const register = async (creds) => {
    await chai.request(server).post('/api/auth/register').send(creds);
    const login = await chai.request(server)
        .post('/api/auth/login')
        .send({ username: creds.username, password: creds.password });
    return { cookie: login.headers['set-cookie'], userId: login.body.data.user.id };
};

// Registration seeds the default categories in the background, so an upsert is the only
// collision-free way to pin one with known group state (user_1_name_1 is unique).
const pinCategory = (userId, name) => Category.findOneAndUpdate(
    { user: userId, name },
    { $set: { type: 'expense', group: 'essential', groupOverridden: false, groupConfidence: 1 } },
    { upsert: true, returnDocument: 'after' },
).lean();

const balanceOf = async (userId) => (await Balance.findOne({ user: userId }).lean()).amount;

describe('Cross-user isolation Integration Tests', () => {
    let owner, intruder;

    beforeEach(async () => {
        owner = await register({
            name: 'Owner', username: 'owneruser', email: 'owner@example.com', password: 'password123',
        });
        intruder = await register({
            name: 'Intruder', username: 'intruderuser', email: 'intruder@example.com', password: 'password123',
        });
        // Let the seeding upserts land before pinning, or a late seed overwrites the pin.
        await drainBackgroundJobs();
        await pinCategory(owner.userId, 'food');
        await pinCategory(owner.userId, 'book');
        // The intruder needs these too: patchTransaction validates the new category against
        // the caller and deleteCategory counts the caller's transactions, so a category
        // missing on that side would refuse the request for the wrong reason.
        await pinCategory(intruder.userId, 'transport');
        await pinCategory(intruder.userId, 'food');
        await pinCategory(intruder.userId, 'book');
    });

    const addTransaction = async (cookie, overrides = {}) => {
        const res = await chai.request(server)
            .post('/api/transaction')
            .set('Cookie', cookie)
            .send({
                description: 'Owner lunch',
                amount: 250_000,
                category: 'food',
                type: 'expense',
                time: '1/15/2026 10:30:00',
                transaction_timezone: TZ,
                currency: 'IDR',
                ...overrides,
            });
        expect(res).to.have.status(201);
        return res.body.data.transaction.id;
    };

    describe('PATCH /api/transaction/:id', () => {
        it('cannot patch another user\'s transaction', async () => {
            const txId = await addTransaction(owner.cookie);
            await drainBackgroundJobs();
            const ownerBalanceBefore = await balanceOf(owner.userId);
            const intruderBalanceBefore = await balanceOf(intruder.userId);

            const res = await chai.request(server)
                .patch(`/api/transaction/${txId}`)
                .set('Cookie', intruder.cookie)
                .send({ description: 'hijacked', category: 'transport', amount: 999_000 });

            expect(res).to.have.status(404);

            const stored = await Transaction.findById(txId).lean();
            expect(stored.description).to.equal('Owner lunch');
            expect(stored.category).to.equal('food');
            expect(stored.amount).to.equal(250_000);
            expect(String(stored.user)).to.equal(owner.userId);
            expect(await balanceOf(owner.userId)).to.equal(ownerBalanceBefore);
            // A missing user filter would $inc the CALLER's balance by the signed difference.
            expect(await balanceOf(intruder.userId)).to.equal(intruderBalanceBefore);
        });

        it('cannot move another user\'s transaction into a different month', async () => {
            const txId = await addTransaction(owner.cookie);
            await drainBackgroundJobs();
            const original = await Transaction.findById(txId).lean();

            const res = await chai.request(server)
                .patch(`/api/transaction/${txId}`)
                .set('Cookie', intruder.cookie)
                .send({ time: '6/15/2026 10:30:00', transaction_timezone: TZ });

            expect(res).to.have.status(404);

            const stored = await Transaction.findById(txId).lean();
            expect(stored.time.getTime()).to.equal(original.time.getTime());
        });
    });

    describe('DELETE /api/transaction/:id', () => {
        it('cannot delete another user\'s transaction', async () => {
            const txId = await addTransaction(owner.cookie);
            await drainBackgroundJobs();
            const ownerBalanceBefore = await balanceOf(owner.userId);
            const intruderBalanceBefore = await balanceOf(intruder.userId);

            const res = await chai.request(server)
                .delete(`/api/transaction/${txId}`)
                .set('Cookie', intruder.cookie);

            expect(res).to.have.status(404);

            const stored = await Transaction.findById(txId).lean();
            expect(stored, 'owner transaction was deleted').to.not.be.null;
            expect(stored.amount).to.equal(250_000);
            expect(await balanceOf(owner.userId)).to.equal(ownerBalanceBefore);
            // Deleting an expense credits the balance back, so a leak shows up as a richer intruder.
            expect(await balanceOf(intruder.userId)).to.equal(intruderBalanceBefore);
        });
    });

    describe('PATCH /api/goal/:id', () => {
        it('cannot patch another user\'s goal', async () => {
            const goal = await Goal.create({
                user: owner.userId, description: 'Owner laptop', price: 15_000_000, savedAmount: 1_000_000,
            });

            const res = await chai.request(server)
                .patch(`/api/goal/${goal._id}`)
                .set('Cookie', intruder.cookie)
                .send({ description: 'hijacked', price: 1, savedAmount: 9_999_999 });

            expect(res).to.have.status(404);

            const stored = await Goal.findById(goal._id).lean();
            expect(stored.description).to.equal('Owner laptop');
            expect(stored.price).to.equal(15_000_000);
            expect(stored.savedAmount).to.equal(1_000_000);
            expect(stored.achieve).to.equal(0);
        });
    });

    describe('DELETE /api/goal/:id', () => {
        it('cannot delete another user\'s goal', async () => {
            const goal = await Goal.create({
                user: owner.userId, description: 'Owner holiday', price: 10_000_000, savedAmount: 2_000_000,
            });

            const res = await chai.request(server)
                .delete(`/api/goal/${goal._id}`)
                .set('Cookie', intruder.cookie);

            expect(res).to.have.status(404);

            const stored = await Goal.findById(goal._id).lean();
            expect(stored, 'owner goal was deleted').to.not.be.null;
            expect(stored.savedAmount).to.equal(2_000_000);
        });
    });

    describe('PATCH /api/category/:id/rename', () => {
        it('cannot rename another user\'s category', async () => {
            const txId = await addTransaction(owner.cookie);
            await drainBackgroundJobs();
            const ownerFood = await Category.findOne({ user: owner.userId, name: 'food' }).lean();

            const res = await chai.request(server)
                .patch(`/api/category/${ownerFood._id}/rename`)
                .set('Cookie', intruder.cookie)
                .send({ name: 'hijacked' });

            expect(res).to.have.status(404);

            const stored = await Category.findById(ownerFood._id).lean();
            expect(stored.name).to.equal('food');
            // The rename also rewrites every transaction carrying the old name.
            const tx = await Transaction.findById(txId).lean();
            expect(tx.category).to.equal('food');
            expect(await Category.countDocuments({ user: intruder.userId, name: 'hijacked' })).to.equal(0);
        });
    });

    describe('PATCH /api/category/:id/group', () => {
        it('cannot regroup another user\'s category', async () => {
            const ownerFood = await Category.findOne({ user: owner.userId, name: 'food' }).lean();

            const res = await chai.request(server)
                .patch(`/api/category/${ownerFood._id}/group`)
                .set('Cookie', intruder.cookie)
                .send({ group: 'savings' });

            expect(res).to.have.status(404);

            const stored = await Category.findById(ownerFood._id).lean();
            expect(stored.group).to.equal('essential');
            // groupOverridden locks classifyAll out, so a leak here silently freezes the owner's taxonomy.
            expect(stored.groupOverridden).to.equal(false);
        });
    });

    describe('DELETE /api/category/:id', () => {
        it('cannot delete another user\'s category', async () => {
            // 'book' is deliberately unused: a 409 on transactions in use would
            // refuse the request without proving anything about ownership.
            const ownerBook = await Category.findOne({ user: owner.userId, name: 'book' }).lean();

            const res = await chai.request(server)
                .delete(`/api/category/${ownerBook._id}`)
                .set('Cookie', intruder.cookie);

            expect(res).to.have.status(404);

            const stored = await Category.findById(ownerBook._id).lean();
            expect(stored, 'owner category was deleted').to.not.be.null;
            expect(stored.name).to.equal('book');
        });
    });
});
