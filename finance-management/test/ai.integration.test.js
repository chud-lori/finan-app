// Cloudflare is replaced by a stand-in; everything else is the real app and database.
const chai = require('chai');
const chaiHttp = require('chai-http');
const { expect } = require('chai');
const server = require('./server');
const keys = require('../config/keys');
const { drainBackgroundJobs } = require('../helpers/backgroundJobs');
const User = require('../models/user.model');
const Category = require('../models/category.model');
const Transaction = require('../models/transaction.model');
const AiUsage = require('../models/aiUsage.model');
const CategoryBreakdown = require('../models/categoryBreakdown.model');

chai.use(chaiHttp);

const MONTH = '2026-03';
const realFetch = globalThis.fetch;
let sent;
let reply;

const groupsReply = (groups) => () => Response.json({ success: true, result: {
    choices: [{ message: { content: JSON.stringify({ groups }) } }], usage: { prompt_tokens: 1000, completion_tokens: 100 },
} });

const signUp = async (name, { on = true } = {}) => {
    const creds = { name, username: name, email: `${name}@example.com`, password: 'password123' };
    await chai.request(server).post('/api/auth/register').send(creds);
    const login = await chai.request(server).post('/api/auth/login').send({ identifier: creds.email, password: creds.password });
    const cookie = login.headers['set-cookie'];
    const user = (await User.findOne({ username: name }).lean())._id;
    await Category.updateOne({ user, name: 'food' }, { $setOnInsert: { type: 'expense' } }, { upsert: true });
    const call = (method, path, body) => {
        const req = chai.request(server)[method](path).set('Cookie', cookie);
        return body ? req.send(body) : req;
    };
    if (on) await call('patch', '/api/profile/preferences', { aiEnabled: true });
    const add = (rows, over = {}) => Transaction.insertMany(rows.map(([description, amount]) => ({
        user, description, amount, category: 'food', type: 'expense', currency: 'usd',
        time: new Date('2026-03-10T10:00:00Z'), transaction_timezone: 'UTC', ...over,
    })));
    return {
        user, call, add,
        read: async () => (await call('get', `/api/ai/breakdown?category=food&month=${MONTH}&tz=UTC`)).body.data,
        start: () => call('post', '/api/ai/breakdown', { category: 'food', month: MONTH, tz: 'UTC' }),
    };
};

const FOUR = [['Latte', 5], ['Bread', 3], ['Pizza delivery', 20], ['Rice', 12]];

describe('AI category breakdown', () => {
    beforeEach(() => {
        Object.assign(keys, { CF_AI_ACCOUNT_ID: 'account', CF_AI_API_TOKEN: 'test-token' });
        sent = [];
        reply = groupsReply([{ name: 'Delivery', items: [3] }, { name: 'Groceries', items: [1, 4] }, { name: 'Coffee', items: [2] }]);
        globalThis.fetch = async (url, options) => {
            if (!String(url).startsWith('https://api.cloudflare.com/')) return realFetch(url, options);
            sent.push(JSON.parse(options.body));
            return reply();
        };
    });
    afterEach(async () => {
        await drainBackgroundJobs();
        globalThis.fetch = realFetch;
        Object.assign(keys, { CF_AI_ACCOUNT_ID: undefined, CF_AI_API_TOKEN: undefined });
    });

    it('is off until the user turns it on, and hidden without a token', async () => {
        const { call, start, add } = await signUp('aioff', { on: false });
        await add(FOUR);
        expect((await call('get', '/api/ai/status')).body.data).to.deep.equal({ available: true, enabled: false, limit: 3, left: 3 });
        const refused = await start();
        expect(refused).to.have.status(409);
        expect(refused.body.code).to.equal('AI_OFF');
        keys.CF_AI_API_TOKEN = undefined;
        expect((await call('get', '/api/ai/status')).body.data.available).to.equal(false);
        expect(await start()).to.have.status(503);
        expect(sent).to.have.length(0);
    });

    it('answers at once, sorts in the background and adds up the ledger', async () => {
        const { start, read, add, user } = await signUp('airun');
        await add(FOUR);
        await add([['Old bread', 99]], { time: new Date('2026-02-10T10:00:00Z') });
        const started = await start();
        expect(started).to.have.status(202);
        expect(started.body.data).to.include({ status: 'pending', left: 2 });
        await drainBackgroundJobs();

        const data = await read();
        expect(data).to.include({ status: 'idle', total: 40, count: 4, canSort: false, left: 2 });
        expect(data.groups.map(g => [g.name, g.total])).to.deep.equal([['Delivery', 20], ['Groceries', 15], ['Coffee', 5]]);
        expect(JSON.stringify(sent[0])).to.not.match(/Old bread|airun|example\.com/);

        expect(sent[0].messages[1].content).to.include('1. Bread\n2. Latte\n3. Pizza delivery\n4. Rice');

        const app = await AiUsage.findOne({ user: null }).lean();
        expect(app.neurons).to.be.closeTo(9.091 + 2.7273, 0.01);

        // A new entry shows as unsorted without another request.
        await add([['Donut', 2]]);
        expect(await read()).to.deep.include({ total: 42, canSort: true });
        expect((await CategoryBreakdown.findOne({ user }).lean()).labels[0]).to.have.all.keys('key', 'group');
        expect(sent).to.have.length(1);
    });

    it('sends only what is new, and keeps what the user moved', async () => {
        const { start, read, add, call } = await signUp('aimove');
        await add(FOUR);
        await start(); await drainBackgroundJobs();
        const moved = await call('patch', '/api/ai/breakdown', { category: 'food', month: MONTH, tz: 'UTC', key: 'rice', group: 'home cooking' });
        expect(moved).to.have.status(200);
        await add([['Donut', 2]]);
        reply = groupsReply([{ name: 'coffee', items: [1] }]);
        await start(); await drainBackgroundJobs();
        expect(sent[1].messages[1].content).to.include('1. Donut').and.not.include('Rice');
        const names = Object.fromEntries((await read()).groups.map(g => [g.name, g.entries.map(e => e.key).sort()]));
        expect(names['Home cooking']).to.deep.equal(['rice']);
        expect(names.Coffee).to.include('donut');
        for (const body of [{ key: 'not mine', group: 'X' }, { key: 'rice', group: '' }, { key: { $ne: '' }, group: 'X' }]) {
            expect(await call('patch', '/api/ai/breakdown', { category: 'food', month: MONTH, ...body })).to.have.status(400);
        }
    });

    it('gives the request back when the AI fails, up to a point', async () => {
        const { start, read, add } = await signUp('aifail');
        await add(FOUR);
        reply = () => Response.json({ success: false, errors: [{ code: 3040 }] }, { status: 429 });
        await start(); await drainBackgroundJobs();
        expect(await read()).to.deep.include({ status: 'failed', left: 3, canSort: true });
        for (let i = 0; i < 8; i += 1) { await start(); await drainBackgroundJobs(); }
        expect(sent).to.have.length(9);
        expect((await start()).body.code).to.equal('AI_LIMIT');
        expect(sent).to.have.length(9);
    });

    it('stops at three a day, except for a user marked in the database', async () => {
        const { start, add, user, call } = await signUp('ailimit');
        await call('patch', '/api/profile/preferences', { aiUnlimited: true });
        await call('patch', '/api/profile/identity', { name: 'Ai Limit', aiUnlimited: true });
        await add(FOUR);
        for (let i = 0; i < 3; i += 1) {
            expect(await start()).to.have.status(202);
            await drainBackgroundJobs();
            await CategoryBreakdown.deleteMany({ user });
        }
        const refused = await start();
        expect(refused).to.have.status(429);
        expect(refused.body.code).to.equal('AI_LIMIT');

        await User.collection.updateOne({ _id: user }, { $set: { aiUnlimited: true } });
        expect((await call('get', '/api/ai/status')).body.data).to.include({ limit: null, left: null });
        expect(await start()).to.have.status(202);
    });

    it('never passes the daily amount of the whole app, even in parallel', async () => {
        const people = [];
        for (const name of ['aione', 'aitwo', 'aithree']) people.push(await signUp(name));
        await Promise.all(people.map(p => p.add(FOUR)));
        await AiUsage.create({ user: null, day: new Date().toISOString().slice(0, 10), neurons: keys.AI_DAILY_NEURONS - 40, expiresAt: new Date(Date.now() + 1e7) });
        const results = await Promise.all(people.map(p => p.start()));
        expect(results.map(r => r.status).sort()).to.deep.equal([202, 429, 429]);
        await drainBackgroundJobs();
        expect(sent).to.have.length(1);
        const refused = people[results.findIndex(r => r.status === 429)];
        expect(await refused.read()).to.include({ status: 'idle', left: 3 });
        expect(await AiUsage.findOne({ user: refused.user }).lean()).to.include({ requests: 0, attempts: 0 });
    });

    it('starts one run when two taps arrive together', async () => {
        const { start, read, add } = await signUp('aitwice');
        await add(FOUR);
        const both = await Promise.all([start(), start()]);
        expect(both.map(r => r.status)).to.deep.equal([202, 202]);
        await drainBackgroundJobs();
        expect(sent).to.have.length(1);
        expect((await read()).left).to.equal(2);
    });

    it('does not spend a request on a few entries, or see another user', async () => {
        const mine = await signUp('aimine');
        const other = await signUp('aiother');
        await other.add(FOUR);
        await mine.add(FOUR.slice(0, 3));
        expect(await mine.start()).to.have.status(200);
        expect(await mine.read()).to.deep.include({ total: 28, canSort: false, left: 3 });
        expect(sent).to.have.length(0);
    });

    it('keeps a move made while a run is going, and can move it again', async () => {
        const { start, read, add, call } = await signUp('airace');
        await add(FOUR);
        let finish;
        const held = new Promise((resolve) => { finish = resolve; });
        const answer = reply;
        reply = async () => { await held; return answer(); };
        await start();
        const move = (group) => call('patch', '/api/ai/breakdown', { category: 'food', month: MONTH, tz: 'UTC', key: 'latte', group });
        expect(await move('Treats')).to.have.status(200);
        finish();
        await drainBackgroundJobs();
        const groupOf = async () => (await read()).groups.find(g => g.entries.some(e => e.key === 'latte')).name;
        expect(await groupOf()).to.equal('Treats');
        await move('Drinks');
        expect(await groupOf()).to.equal('Drinks');
        expect((await read()).status).to.equal('idle');
    });

    it('keeps the reserved amount when the answer does not say what it used', async () => {
        const { start, add } = await signUp('ainousage');
        await add(FOUR);
        const answer = reply;
        reply = async () => { const body = await answer().json(); delete body.result.usage; return Response.json(body); };
        await start(); await drainBackgroundJobs();
        expect((await AiUsage.findOne({ user: null }).lean()).neurons).to.be.above(20);
    });

    it('removes the saved groups when AI is turned off, even with a run going', async () => {
        const { start, add, user, call } = await signUp('aistop');
        await add(FOUR);
        let finish;
        const held = new Promise((resolve) => { finish = resolve; });
        const answer = reply;
        reply = async () => { await held; return answer(); };
        expect(await start()).to.have.status(202);
        await call('patch', '/api/profile/preferences', { aiEnabled: false });
        finish();
        await drainBackgroundJobs();
        expect(await CategoryBreakdown.countDocuments({ user })).to.equal(0);
    });
});
