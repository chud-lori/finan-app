const chai = require('chai');
const chaiHttp = require('chai-http');
const { expect } = require('chai');
const server = require('./server');

const User        = require('../models/user.model');
const Balance     = require('../models/balance.model');
const Snapshot    = require('../models/snapshot.model');
const MLInsight   = require('../models/mlinsight.model');
const Project     = require('../models/project.model');
const Transaction = require('../models/transaction.model');

chai.use(chaiHttp);

const TZ = 'Asia/Jakarta';

describe('Projects — spend that spans categories and has a start and an end', () => {
    let cookie, userId;        // the project owner
    let otherCookie, otherId;  // a second account, for the cross-user checks

    const register = async (suffix) => {
        const creds = {
            name: `Project ${suffix}`,
            username: `project${suffix}`,
            email: `project${suffix}@example.com`,
            password: 'password123',
        };
        await chai.request(server).post('/api/auth/register').send(creds);
        const login = await chai.request(server)
            .post('/api/auth/login')
            .send({ identifier: creds.email, password: creds.password });
        const user = await User.findOne({ email: creds.email });
        return { cookie: login.headers['set-cookie'], userId: user._id };
    };

    beforeEach(async () => {
        ({ cookie, userId } = await register('owner'));
        ({ cookie: otherCookie, userId: otherId } = await register('other'));
    });

    // Returns the created transaction's id — the tag endpoint addresses rows by _id.
    const addTx = async (authCookie, { category, amount, time, type = 'expense' }) => {
        const res = await chai.request(server).post('/api/transaction').set('Cookie', authCookie).send({
            description: `${category} row`, amount, category, type,
            time, currency: 'idr', transaction_timezone: TZ,
        });
        expect(res).to.have.status(201);
        return res.body.data.transaction.id;
    };

    const createProject = (authCookie, body) =>
        chai.request(server).post('/api/projects').set('Cookie', authCookie).send(body);

    const listProjects = (authCookie) =>
        chai.request(server).get('/api/projects').set('Cookie', authCookie);

    const newProject = async (authCookie, overrides = {}) => {
        const res = await createProject(authCookie, {
            name: 'Bali trip', budget: 10_000_000, startDate: '2026-09-01', ...overrides,
        });
        expect(res).to.have.status(201);
        return res.body.data.project.id;
    };

    describe('GET /api/projects', () => {
        it('returns an empty list for a user with no projects', async () => {
            const res = await listProjects(cookie);

            expect(res).to.have.status(200);
            expect(res.body.status).to.equal(1);
            expect(res.body.data.projects).to.be.an('array').with.lengthOf(0);
        });

        it('returns 401 without a session', async () => {
            const res = await chai.request(server).get('/api/projects');
            expect(res).to.have.status(401);
        });

        it('totals tagged expenses across categories and breaks them down', async () => {
            const flights = await addTx(cookie, { category: 'transport', amount: 4_000_000, time: '2026-09-02 09:00:00' });
            const hotel   = await addTx(cookie, { category: 'travel',    amount: 3_000_000, time: '2026-09-03 09:00:00' });
            const dinner  = await addTx(cookie, { category: 'food',      amount: 500_000,   time: '2026-09-04 09:00:00' });
            const projectId = await newProject(cookie);

            const tag = await chai.request(server)
                .post(`/api/projects/${projectId}/tag`)
                .set('Cookie', cookie)
                .send({ transactionIds: [flights, hotel, dinner] });
            expect(tag).to.have.status(200);
            expect(tag.body.data.tagged).to.equal(3);

            const res = await listProjects(cookie);
            const project = res.body.data.projects[0];

            expect(project.spend).to.equal(7_500_000);
            expect(project.txCount).to.equal(3);
            expect(project.remaining).to.equal(2_500_000);
            expect(project.savingsOutflow).to.equal(0);
            // Biggest line first, so the page can render the breakdown as it arrives.
            expect(project.byCategory).to.deep.equal([
                { category: 'transport', total: 4_000_000, count: 1 },
                { category: 'travel',    total: 3_000_000, count: 1 },
                { category: 'food',      total: 500_000,   count: 1 },
            ]);
        });

        it('leaves remaining null when the project has no budget', async () => {
            const projectId = await newProject(cookie, { budget: 0 });
            const tx = await addTx(cookie, { category: 'food', amount: 250_000, time: '2026-09-05 09:00:00' });
            await chai.request(server).post(`/api/projects/${projectId}/tag`).set('Cookie', cookie)
                .send({ transactionIds: [tx] });

            const res = await listProjects(cookie);
            expect(res.body.data.projects[0].budget).to.equal(0);
            expect(res.body.data.projects[0].remaining).to.equal(null);
        });

        // The deliberate deviation from the savings-exclusion rule: a cost total must include the investment leg.
        it('counts a tagged savings purchase in spend and reports it separately', async () => {
            const fund = await addTx(cookie, { category: 'mutual fund', amount: 5_000_000, time: '2026-09-06 09:00:00' });
            const fee  = await addTx(cookie, { category: 'admin',       amount: 100_000,   time: '2026-09-06 10:00:00' });
            const projectId = await newProject(cookie, { name: 'House deposit', budget: 0 });

            await chai.request(server).post(`/api/projects/${projectId}/tag`).set('Cookie', cookie)
                .send({ transactionIds: [fund, fee] });

            const res = await listProjects(cookie);
            const project = res.body.data.projects[0];
            expect(project.spend).to.equal(5_100_000);
            expect(project.savingsOutflow).to.equal(5_000_000);
        });

        it('counts a tagged income row in txCount but never in spend', async () => {
            const refund = await addTx(cookie, { category: 'salary', amount: 1_000_000, time: '2026-09-07 09:00:00', type: 'income' });
            const hotel  = await addTx(cookie, { category: 'travel', amount: 2_000_000, time: '2026-09-07 10:00:00' });
            const projectId = await newProject(cookie);

            await chai.request(server).post(`/api/projects/${projectId}/tag`).set('Cookie', cookie)
                .send({ transactionIds: [refund, hotel] });

            const res = await listProjects(cookie);
            const project = res.body.data.projects[0];
            expect(project.txCount).to.equal(2);
            expect(project.spend).to.equal(2_000_000);
            expect(project.byCategory.map(c => c.category)).to.deep.equal(['travel']);
        });

        it('reports open projects before closed ones', async () => {
            const done = await newProject(cookie, { name: 'Kitchen', startDate: '2026-07-01' });
            await chai.request(server).patch(`/api/projects/${done}`).set('Cookie', cookie).send({ closed: true });
            await newProject(cookie, { name: 'Bathroom', startDate: '2026-06-01' });

            const res = await listProjects(cookie);
            expect(res.body.data.projects.map(p => p.name)).to.deep.equal(['Bathroom', 'Kitchen']);
        });
    });

    describe('POST /api/projects', () => {
        it('creates a project at zero spend', async () => {
            const res = await createProject(cookie, {
                name: '  Bali trip ', budget: 10_000_000, startDate: '2026-09-01', endDate: '2026-09-14',
            });

            expect(res).to.have.status(201);
            const project = res.body.data.project;
            expect(project.name).to.equal('Bali trip');
            expect(project.budget).to.equal(10_000_000);
            expect(project.startDate).to.equal('2026-09-01');
            expect(project.endDate).to.equal('2026-09-14');
            expect(project.closed).to.equal(false);
            expect(project.spend).to.equal(0);
            expect(project.savingsOutflow).to.equal(0);
            expect(project.txCount).to.equal(0);
            expect(project.remaining).to.equal(10_000_000);
            expect(project.byCategory).to.deep.equal([]);
        });

        it('defaults budget to 0 and endDate to null', async () => {
            const res = await createProject(cookie, { name: 'Open ended', startDate: '2026-09-01' });

            expect(res).to.have.status(201);
            expect(res.body.data.project.budget).to.equal(0);
            expect(res.body.data.project.endDate).to.equal(null);
            expect(res.body.data.project.remaining).to.equal(null);
        });

        it('strips markup from the name', async () => {
            const res = await createProject(cookie, { name: '<b>Renovation</b>', startDate: '2026-09-01' });
            expect(res).to.have.status(201);
            expect(res.body.data.project.name).to.equal('Renovation');
        });

        it('rejects invalid payloads', async () => {
            const cases = [
                {},
                { name: 'No start' },
                { name: '', startDate: '2026-09-01' },
                { name: 'Bad date', startDate: '01-09-2026' },
                { name: 'Bad date', startDate: '2026-09-31' },
                { name: 'Bad budget', budget: -1, startDate: '2026-09-01' },
                { name: 'Bad budget', budget: 'lots', startDate: '2026-09-01' },
                { name: 'Backwards', startDate: '2026-09-10', endDate: '2026-09-01' },
                { name: 'x'.repeat(101), startDate: '2026-09-01' },
            ];

            for (const body of cases) {
                const res = await createProject(cookie, body);
                expect(res, JSON.stringify(body)).to.have.status(400);
            }
            expect(await Project.countDocuments({ user: userId })).to.equal(0);
        });

        it('refuses a duplicate name for the same user but allows it for another', async () => {
            await newProject(cookie);

            const duplicate = await createProject(cookie, { name: 'Bali trip', startDate: '2026-10-01' });
            expect(duplicate).to.have.status(409);

            // The unique index is (user, name) — two accounts may each run a "Bali trip".
            const theirs = await createProject(otherCookie, { name: 'Bali trip', startDate: '2026-10-01' });
            expect(theirs).to.have.status(201);
        });
    });

    describe('PATCH /api/projects/:id', () => {
        it('updates the name, budget, endDate and closed flag', async () => {
            const projectId = await newProject(cookie);
            const tx = await addTx(cookie, { category: 'travel', amount: 1_000_000, time: '2026-09-03 09:00:00' });
            await chai.request(server).post(`/api/projects/${projectId}/tag`).set('Cookie', cookie)
                .send({ transactionIds: [tx] });

            const res = await chai.request(server)
                .patch(`/api/projects/${projectId}`)
                .set('Cookie', cookie)
                .send({ name: 'Bali trip 2026', budget: 4_000_000, endDate: '2026-09-20', closed: true });

            expect(res).to.have.status(200);
            const project = res.body.data.project;
            expect(project.name).to.equal('Bali trip 2026');
            expect(project.budget).to.equal(4_000_000);
            expect(project.endDate).to.equal('2026-09-20');
            expect(project.closed).to.equal(true);
            // A response that carries spend carries the real one, not a zero.
            expect(project.spend).to.equal(1_000_000);
            expect(project.remaining).to.equal(3_000_000);
        });

        it('clears the endDate when sent an explicit null', async () => {
            const projectId = await newProject(cookie, { endDate: '2026-09-14' });

            const res = await chai.request(server)
                .patch(`/api/projects/${projectId}`)
                .set('Cookie', cookie)
                .send({ endDate: null });

            expect(res).to.have.status(200);
            expect(res.body.data.project.endDate).to.equal(null);
        });

        it('rejects an empty patch, a bad id and an endDate before the start', async () => {
            const projectId = await newProject(cookie);

            const empty = await chai.request(server).patch(`/api/projects/${projectId}`).set('Cookie', cookie).send({});
            expect(empty).to.have.status(400);

            const badId = await chai.request(server).patch('/api/projects/not-an-id').set('Cookie', cookie).send({ closed: true });
            expect(badId).to.have.status(400);

            const backwards = await chai.request(server).patch(`/api/projects/${projectId}`).set('Cookie', cookie)
                .send({ endDate: '2026-08-01' });
            expect(backwards).to.have.status(400);
            expect((await Project.findById(projectId)).endDate).to.equal(null);
        });
    });

    describe('DELETE /api/projects/:id', () => {
        it('clears the tag but keeps the transactions and the balance', async () => {
            const tx = await addTx(cookie, { category: 'travel', amount: 2_000_000, time: '2026-09-03 09:00:00' });
            const projectId = await newProject(cookie);
            await chai.request(server).post(`/api/projects/${projectId}/tag`).set('Cookie', cookie)
                .send({ transactionIds: [tx] });

            const before = (await Balance.findOne({ user: userId })).amount;

            const res = await chai.request(server).delete(`/api/projects/${projectId}`).set('Cookie', cookie);
            expect(res).to.have.status(200);
            expect(res.body.data.untagged).to.equal(1);

            expect(await Project.countDocuments({ user: userId })).to.equal(0);
            expect(await Transaction.countDocuments({ user: userId })).to.equal(1);
            expect((await Transaction.findById(tx)).project).to.equal(null);
            expect((await Balance.findOne({ user: userId })).amount).to.equal(before);
        });

        it('returns 404 for a project the caller does not own', async () => {
            const theirs = await newProject(otherCookie, { name: 'Their trip' });

            const res = await chai.request(server).delete(`/api/projects/${theirs}`).set('Cookie', cookie);
            expect(res).to.have.status(404);
            expect(await Project.countDocuments({ user: otherId })).to.equal(1);
        });
    });

    describe('POST /api/projects/:id/tag', () => {
        it('tags every row in a date range read in the caller timezone', async () => {
            const inside = await addTx(cookie, { category: 'travel', amount: 1_000_000, time: '2026-09-01 00:30:00' });
            const also   = await addTx(cookie, { category: 'food',   amount: 200_000,   time: '2026-09-14 23:30:00' });
            const before = await addTx(cookie, { category: 'food',   amount: 300_000,   time: '2026-08-31 23:30:00' });
            const after  = await addTx(cookie, { category: 'food',   amount: 400_000,   time: '2026-09-15 00:30:00' });
            const projectId = await newProject(cookie);

            const res = await chai.request(server)
                .post(`/api/projects/${projectId}/tag?tz=${encodeURIComponent(TZ)}`)
                .set('Cookie', cookie)
                .send({ from: '2026-09-01', to: '2026-09-14' });

            expect(res).to.have.status(200);
            expect(res.body.data.tagged).to.equal(2);

            const tagged = await Transaction.find({ user: userId, project: projectId }).select('_id').lean();
            expect(tagged.map(t => String(t._id)).sort()).to.deep.equal([String(inside), String(also)].sort());
            expect((await Transaction.findById(before)).project).to.equal(null);
            expect((await Transaction.findById(after)).project).to.equal(null);
        });

        it('shows the project of one tagged entry in the ledger list, and null on the rest', async () => {
            const flight = await addTx(cookie, { category: 'transport', amount: 400, time: '2026-08-02 09:00:00' });
            const lunch  = await addTx(cookie, { category: 'food',      amount: 20,  time: '2026-08-02 12:00:00' });
            const projectId = await newProject(cookie);
            await chai.request(server).post(`/api/projects/${projectId}/tag`).set('Cookie', cookie)
                .send({ transactionIds: [flight] });

            const res = await chai.request(server).get('/api/transaction?month=2026-08').set('Cookie', cookie);
            const projectOf = Object.fromEntries(res.body.data.transactions.map(t => [t.id, t.project]));
            expect(projectOf).to.deep.equal({ [flight]: projectId, [lunch]: null });
        });

        it('cannot tag another user\'s transaction', async () => {
            const theirTx = await addTx(otherCookie, { category: 'food', amount: 900_000, time: '2026-09-03 09:00:00' });
            const mine = await newProject(cookie);

            const res = await chai.request(server)
                .post(`/api/projects/${mine}/tag`)
                .set('Cookie', cookie)
                .send({ transactionIds: [theirTx] });

            expect(res).to.have.status(200);
            expect(res.body.data.tagged).to.equal(0);
            expect((await Transaction.findById(theirTx)).project).to.equal(null);

            const list = await listProjects(cookie);
            expect(list.body.data.projects[0].spend).to.equal(0);
            expect(list.body.data.projects[0].txCount).to.equal(0);
        });

        it('cannot tag into another user\'s project', async () => {
            const theirs = await newProject(otherCookie, { name: 'Their trip' });
            const mineTx = await addTx(cookie, { category: 'food', amount: 100_000, time: '2026-09-03 09:00:00' });

            const res = await chai.request(server)
                .post(`/api/projects/${theirs}/tag`)
                .set('Cookie', cookie)
                .send({ transactionIds: [mineTx] });

            expect(res).to.have.status(404);
            expect((await Transaction.findById(mineTx)).project).to.equal(null);
        });

        it('rejects a selector that is neither a list nor a complete range', async () => {
            const projectId = await newProject(cookie);
            const cases = [
                {},
                { transactionIds: [] },
                { transactionIds: ['abc'], from: '2026-09-01', to: '2026-09-02' },
                { from: '2026-09-01' },
                { from: '2026-09-10', to: '2026-09-01' },
                { transactionIds: Array.from({ length: 501 }, () => '507f1f77bcf86cd799439011') },
            ];

            for (const body of cases) {
                const res = await chai.request(server)
                    .post(`/api/projects/${projectId}/tag`).set('Cookie', cookie).send(body);
                expect(res, JSON.stringify(body).slice(0, 80)).to.have.status(400);
            }
        });

        // Tagging changes no amount, so none of the money-derived state may move.
        it('leaves Balance, Snapshot and the ML insight cache untouched', async () => {
            const tx = await addTx(cookie, { category: 'travel', amount: 2_000_000, time: '2026-09-03 09:00:00' });
            const projectId = await newProject(cookie);
            await MLInsight.updateOne(
                { user: userId, yearMonth: '2026-09' },
                { $set: { generatedAt: new Date(), txCountSnapshot: 1 } },
                { upsert: true },
            );

            const balanceBefore  = (await Balance.findOne({ user: userId })).amount;
            const snapshotBefore = await Snapshot.findOne({ user: userId, yearMonth: '2026-09' }).lean();
            const insightBefore  = await MLInsight.findOne({ user: userId, yearMonth: '2026-09' }).lean();

            const res = await chai.request(server)
                .post(`/api/projects/${projectId}/tag`).set('Cookie', cookie).send({ transactionIds: [tx] });
            expect(res).to.have.status(200);

            expect((await Balance.findOne({ user: userId })).amount).to.equal(balanceBefore);
            const snapshotAfter = await Snapshot.findOne({ user: userId, yearMonth: '2026-09' }).lean();
            expect(snapshotAfter.expense).to.equal(snapshotBefore.expense);
            expect(snapshotAfter.txCount).to.equal(snapshotBefore.txCount);
            expect(String(snapshotAfter.updatedAt)).to.equal(String(snapshotBefore.updatedAt));
            const insightAfter = await MLInsight.findOne({ user: userId, yearMonth: '2026-09' }).lean();
            expect(String(insightAfter.updatedAt)).to.equal(String(insightBefore.updatedAt));
        });
    });

    describe('DELETE /api/projects/:id/tag/:txId', () => {
        it('untags one transaction and leaves the rest of the project alone', async () => {
            const keep = await addTx(cookie, { category: 'travel', amount: 1_000_000, time: '2026-09-03 09:00:00' });
            const drop = await addTx(cookie, { category: 'food',   amount: 250_000,   time: '2026-09-04 09:00:00' });
            const projectId = await newProject(cookie);
            await chai.request(server).post(`/api/projects/${projectId}/tag`).set('Cookie', cookie)
                .send({ transactionIds: [keep, drop] });

            const res = await chai.request(server)
                .delete(`/api/projects/${projectId}/tag/${drop}`).set('Cookie', cookie);
            expect(res).to.have.status(200);

            expect((await Transaction.findById(drop)).project).to.equal(null);
            const list = await listProjects(cookie);
            expect(list.body.data.projects[0].spend).to.equal(1_000_000);
            expect(list.body.data.projects[0].txCount).to.equal(1);
        });

        it('returns 404 for a row that is not tagged to this project', async () => {
            const loose = await addTx(cookie, { category: 'food', amount: 100_000, time: '2026-09-04 09:00:00' });
            const projectId = await newProject(cookie);

            const res = await chai.request(server)
                .delete(`/api/projects/${projectId}/tag/${loose}`).set('Cookie', cookie);
            expect(res).to.have.status(404);
        });

        it('cannot untag another user\'s transaction', async () => {
            const theirTx = await addTx(otherCookie, { category: 'food', amount: 900_000, time: '2026-09-03 09:00:00' });
            const theirProject = await newProject(otherCookie, { name: 'Their trip' });
            await chai.request(server).post(`/api/projects/${theirProject}/tag`).set('Cookie', otherCookie)
                .send({ transactionIds: [theirTx] });

            const res = await chai.request(server)
                .delete(`/api/projects/${theirProject}/tag/${theirTx}`).set('Cookie', cookie);

            expect(res).to.have.status(404);
            expect(String((await Transaction.findById(theirTx)).project)).to.equal(String(theirProject));
        });
    });

    describe('GET /api/projects/:id/transactions', () => {
        const entries = (authCookie, id, query = '') =>
            chai.request(server).get(`/api/projects/${id}/transactions${query}`).set('Cookie', authCookie);
        const seed = (project, count, over = {}) => Transaction.insertMany(Array.from({ length: count }, (_, i) => ({
            user: userId, project, description: `row ${i}`, category: 'food', amount: 10.5, type: 'expense',
            currency: 'usd', time: new Date('2026-09-02T05:00:00Z'), transaction_timezone: TZ, ...over,
        })));

        it('lists only the entries tagged to the project, shaped like the ledger list', async () => {
            const id = await newProject(cookie);
            await addTx(cookie, { category: 'loose', amount: 5, time: '2026-09-02 09:00:00' });
            await seed(id, 1);

            const res = await entries(cookie, id);
            expect(res).to.have.status(200);
            expect(res.body.data).to.include({ total: 1, page: 1, totalPages: 1 });

            const ledger = await chai.request(server).get('/api/transaction?search=row 0').set('Cookie', cookie);
            expect(res.body.data.transactions).to.deep.equal(ledger.body.data.transactions);
        });

        it('goes newest first and never repeats or skips an entry between pages', async () => {
            const id = await newProject(cookie);
            const tied = await seed(id, 5);
            const [newest] = await seed(id, 1, { time: new Date('2026-09-05T05:00:00Z') });
            const [oldest] = await seed(id, 1, { time: new Date('2026-09-01T05:00:00Z') });

            const seen = [];
            for (let page = 1; page <= 4; page++) {
                const { data } = (await entries(cookie, id, `?limit=2&page=${page}`)).body;
                expect(data).to.include({ total: 7, page, totalPages: 4 });
                seen.push(...data.transactions.map(t => t.id));
            }
            expect(seen).to.deep.equal([newest, ...tied.reverse(), oldest].map(t => String(t._id)));
            expect((await entries(cookie, id, '?limit=2&page=5')).body.data.transactions).to.deep.equal([]);
        });

        it('sends 50 unless asked, and never more than 100', async () => {
            const id = await newProject(cookie);
            await seed(id, 101);
            const count = async (query) => (await entries(cookie, id, query)).body.data.transactions.length;
            expect(await count('')).to.equal(50);
            expect(await count('?limit=500')).to.equal(100);
            expect(await count('?limit=-3&page=0')).to.equal(1);
            expect(await count('?limit=abc&page=99999999999999999999')).to.equal(0);
        });

        it('answers an empty list for a project with nothing tagged', async () => {
            const { data } = (await entries(cookie, await newProject(cookie))).body;
            expect(data).to.deep.equal({ transactions: [], total: 0, page: 1, totalPages: 1 });
        });

        it('answers 404 for a project of someone else, 400 for a bad id and 401 without a session', async () => {
            const id = await newProject(cookie);
            await seed(id, 1);
            expect(await entries(otherCookie, id)).to.have.status(404);
            expect(await entries(cookie, 'nope')).to.have.status(400);
            expect(await chai.request(server).get(`/api/projects/${id}/transactions`)).to.have.status(401);
        });
    });

    describe('account deletion', () => {
        it('takes the user\'s projects with it', async () => {
            await newProject(cookie);

            const res = await chai.request(server).delete('/api/auth/account').set('Cookie', cookie)
                .send({ currentPassword: 'password123' });
            expect(res).to.have.status(200);

            expect(await Project.countDocuments({ user: userId })).to.equal(0);
        });
    });
});
