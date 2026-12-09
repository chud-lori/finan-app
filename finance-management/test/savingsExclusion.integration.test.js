// Savings-group outflow is retained, not spent. Both readers here derive their
// figures from Snapshot, so each has to take the savings rows back out of
// `byCategory` rather than trusting the `expense` total.
//
// Surplus (`controllers/recommendation.js`) and time-to-zero are deliberately
// NOT covered: both answer "how much cash is left", and a savings transfer does
// leave the account, so counting it there is correct.
const chai = require('chai');
const chaiHttp = require('chai-http');
const { expect } = require('chai');
const server = require('./server');
const Snapshot = require('../models/snapshot.model');
const Category = require('../models/category.model');

chai.use(chaiHttp);

const TZ = 'Asia/Jakarta';

describe('Savings exclusion in snapshot-derived readers', () => {
    let authCookie;
    let userId;

    beforeEach(async () => {
        const creds = {
            name: 'Savings Exclusion',
            username: 'savingsexcl',
            email: 'savingsexcl@example.com',
            password: 'password123',
        };
        await chai.request(server).post('/api/auth/register').send(creds);
        const login = await chai.request(server).post('/api/auth/login')
            .send({ username: creds.username, password: creds.password });
        authCookie = login.headers['set-cookie'];
        userId = login.body.data.user.id;
    });

    // Marks a category as savings-group under exactly the casing the user typed.
    const markSavings = (name) => Category.findOneAndUpdate(
        { user: userId, name },
        { user: userId, name, type: 'expense', group: 'savings', groupOverridden: true, groupConfidence: 1 },
        { upsert: true, returnDocument: 'after' },
    );

    describe('recap', () => {
        // 1000 earned, 200 really spent, 300 moved into an investment.
        const seedRecapMonths = async (savingsCategoryName) => {
            await Snapshot.create({
                user: userId, yearMonth: '2026-06', income: 1000, expense: 500, txCount: 4,
                byCategory: [
                    { category: 'food', total: 200, count: 2 },
                    { category: savingsCategoryName, total: 300, count: 2 },
                ],
            });
            await Snapshot.create({
                user: userId, yearMonth: '2026-05', income: 1000, expense: 200, txCount: 2,
                byCategory: [{ category: 'food', total: 200, count: 2 }],
            });
            await markSavings(savingsCategoryName);
        };

        const getRecap = () => chai.request(server)
            .get(`/api/transaction/recap?month=2026-06&tz=${encodeURIComponent(TZ)}`)
            .set('Cookie', authCookie);

        it('reports only real spending as spent', async () => {
            await seedRecapMonths('brokerage');

            const res = await getRecap();

            expect(res).to.have.status(200);
            expect(res.body.data.available).to.equal(true);
            expect(res.body.data.tiles.find(t => t.key === 'expense').value).to.equal(200);
        });

        it('computes the savings rate over non-savings expense', async () => {
            await seedRecapMonths('brokerage');

            const res = await getRecap();

            expect(res).to.have.status(200);
            // (1000 - 200) / 1000, not (1000 - 500) / 1000. Money invested is kept,
            // so counting it as spend reports a lower savings rate for saving more.
            expect(res.body.data.tiles.find(t => t.key === 'savingsRate').value).to.equal(80);
            expect(res.body.data.tiles.find(t => t.key === 'net').value).to.equal(800);
        });

        it('excludes a savings category whose name is not lowercase', async () => {
            await seedRecapMonths('Brokerage');

            const res = await getRecap();

            expect(res).to.have.status(200);
            expect(res.body.data.tiles.find(t => t.key === 'expense').value).to.equal(200);
        });
    });

    describe('year over year', () => {
        it('excludes a savings category whose name is not lowercase', async () => {
            // getSavingsCategoryNames lowercases its set, while Snapshot.byCategory
            // keeps the casing the user typed, so a capitalised savings category
            // slipped through a filter that was already meant to drop it.
            await Snapshot.create({
                user: userId, yearMonth: '2025-07', income: 1000, expense: 200, txCount: 2,
                byCategory: [{ category: 'food', total: 200, count: 2 }],
            });
            await Snapshot.create({
                user: userId, yearMonth: '2026-07', income: 1000, expense: 700, txCount: 4,
                byCategory: [
                    { category: 'food', total: 200, count: 2 },
                    { category: 'Brokerage', total: 500, count: 2 },
                ],
            });
            await markSavings('Brokerage');

            const res = await chai.request(server)
                .get('/api/transaction/year-over-year?month=2026-07')
                .set('Cookie', authCookie);

            expect(res).to.have.status(200);
            expect(res.body.data.available).to.equal(true);
            // Real spend held flat at 200; only the investment grew.
            expect(res.body.data.spend).to.equal(200);
            expect(res.body.data.spendDelta).to.equal(0);
        });
    });
});
