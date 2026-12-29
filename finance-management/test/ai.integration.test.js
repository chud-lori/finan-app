// Cloudflare is replaced by a stand-in; everything else is the real app and database.
const chai = require('chai');
const chaiHttp = require('chai-http');
const moment = require('moment-timezone');
const { expect } = require('chai');
const server = require('./server');
const keys = require('../config/keys');
const User = require('../models/user.model');
const Category = require('../models/category.model');
const Transaction = require('../models/transaction.model');
const AiUsage = require('../models/aiUsage.model');

chai.use(chaiHttp);

const realFetch = globalThis.fetch;
const realNow = moment.now;
let sent;
let reply;

const filter = (over) => ({ measure: 'total', type: 'spending', categories: [], words: [], period: 'this_month', compare: '', ...over });
// Categories are given by name and sent back by number, as the AI does.
const says = (over, usage = { prompt_tokens: 1000, completion_tokens: 100 }) => (body) => {
    const numbers = Object.fromEntries([...body.messages[1].content.split('BEGIN')[0].matchAll(/(\d+) ([a-z/ ]+)(?=,|\n)/g)].map(m => [m[2], Number(m[1])]));
    const content = { can_answer: true, ...filter(over), categories: (over.categories || []).map(name => numbers[name]) };
    return Response.json({ success: true, result: { choices: [{ message: { content: JSON.stringify(content) } }], usage } });
};

const signUp = async (name, { on = true } = {}) => {
    const creds = { name, username: name, email: `${name}@example.com`, password: 'password123' };
    await chai.request(server).post('/api/auth/register').send(creds);
    const login = await chai.request(server).post('/api/auth/login').send({ identifier: creds.email, password: creds.password });
    const cookie = login.headers['set-cookie'];
    const user = (await User.findOne({ username: name }).lean())._id;
    for (const [cat, type, group] of [['gift', 'income', 'social'], ['investment', 'income', 'savings'], ['food', 'expense', 'essential'], ['gasoline', 'expense', 'essential'], ['vehicle', 'expense', 'essential'], ['stocks', 'expense', 'savings'], ['salary', 'income', 'other']]) {
        await Category.updateOne({ user, name: cat }, { $set: { type, group } }, { upsert: true });
    }
    const call = (method, path, body) => {
        const req = chai.request(server)[method](path).set('Cookie', cookie);
        return body ? req.send(body) : req;
    };
    if (on) await call('patch', '/api/profile/preferences', { aiQuestions: true });
    const add = (rows) => Transaction.insertMany(rows.map(([description, amount, category, day, type = 'expense']) => ({
        user, description, amount, category, type, currency: 'usd', time: new Date(`${day}T10:00:00Z`), transaction_timezone: 'UTC',
    })));
    return {
        user, call, add,
        ask: (question = 'How much did I spend?') => call('post', '/api/ai/ask', { question, tz: 'UTC' }),
        run: async (over) => (await call('post', '/api/ai/answer', { filter: filter(over), tz: 'UTC' })).body.data?.answer,
    };
};

const LEDGER = [
    ['Fuel', 40, 'gasoline', '2026-05-02'], ['Fuel', 30.5, 'Gasoline', '2026-04-20'], ['New tyres', 200, 'vehicle', '2026-04-05'],
    ['Lunch', 12, 'food', '2026-05-10'], ['Scarf and lunch', 18, 'food', '2026-04-10'], ['Dinner', 50, 'food', '2026-04-28'],
    ['Index fund', 500, 'stocks', '2026-05-03'], ['Pay', 3000, 'salary', '2026-05-01', 'income'],
];

describe('AI questions', () => {
    beforeEach(() => {
        moment.now = () => Date.parse('2026-05-14T12:00:00Z');
        Object.assign(keys, { CF_AI_ACCOUNT_ID: 'account', CF_AI_API_TOKEN: 'test-token' });
        sent = [];
        reply = says({});
        globalThis.fetch = async (url, options) => {
            if (!String(url).startsWith('https://api.cloudflare.com/')) return realFetch(url, options);
            const body = JSON.parse(options.body);
            sent.push(body);
            return reply(body);
        };
    });
    afterEach(() => {
        moment.now = realNow;
        globalThis.fetch = realFetch;
        Object.assign(keys, { CF_AI_ACCOUNT_ID: undefined, CF_AI_API_TOKEN: undefined });
    });

    it('is off until the user turns it on, and hidden without a token', async () => {
        const { call, ask } = await signUp('askoff', { on: false });
        expect((await call('get', '/api/ai/status')).body.data).to.deep.equal({ available: true, enabled: false, limit: 10, left: 10 });
        expect((await ask()).body.code).to.equal('AI_OFF');
        expect(await ask()).to.have.status(409);
        expect(await call('post', '/api/ai/answer', { filter: filter() })).to.have.status(409);
        keys.CF_AI_API_TOKEN = undefined;
        expect(await ask()).to.have.status(503);
        expect(sent).to.have.length(0);
    });

    it('answers across categories, and every total equals its parts', async () => {
        const { ask, add } = await signUp('askcar');
        await add(LEDGER);
        reply = says({ categories: ['gasoline', 'vehicle'], period: 'last_3_months' });
        const { status, body: { data } } = await ask('How much did my car cost me in the last 3 months?');
        expect(status).to.equal(200);
        expect(data).to.include({ status: 'answered', left: 9 });
        expect(data.answer).to.deep.include({ value: 270.5, total: 270.5, count: 3, compare: null });
        expect(data.answer.categories).to.deep.equal([{ name: 'vehicle', total: 200, count: 1 }, { name: 'gasoline', total: 70.5, count: 2 }]);
        expect(data.answer.entries.reduce((s, e) => s + e.amount, 0)).to.equal(270.5);
        expect(JSON.stringify(sent[0])).to.not.match(/tyres|270|askcar|example\.com/);
    });

    it('counts only the salary when the AI names no category for it', async () => {
        const { ask, add } = await signUp('asksalary');
        await add([...LEDGER, ['Birthday money', 75, 'gift', '2026-05-06', 'income']]);
        reply = says({ type: 'income' });
        const { body: { data: { answer } } } = await ask('gaji bulan ini udah masuk berapa');
        expect(answer.filter.categories).to.deep.equal(['salary']);
        expect(answer.total).to.equal(3000);
    });

    it('keeps savings out of spending, and income apart', async () => {
        const { run, add } = await signUp('asktypes');
        await add(LEDGER);
        expect((await run({})).total).to.equal(52);
        expect((await run({ type: 'saving' })).total).to.equal(500);
        expect((await run({ type: 'income' })).total).to.equal(3000);
        // Income categories by default, used here for money that went out.
        await add([['Birthday present', 80, 'gift', '2026-05-04'], ['Bonds', 700, 'investment', '2026-05-04']]);
        expect((await run({})).total).to.equal(132);
        expect(await run({ categories: ['gift'] })).to.deep.include({ total: 80, count: 1 });
        expect((await run({ type: 'saving' })).total).to.equal(1200);
    });

    it('keeps savings apart when an old category name has capitals', async () => {
        const { run, add, user } = await signUp('askcapitals');
        await Category.collection.insertOne({ user, name: 'Index Fund', type: 'expense', group: 'savings' });
        await add([['Monthly', 900, 'index fund', '2026-05-04'], ['Lunch', 10, 'food', '2026-05-04']]);
        expect((await run({})).total).to.equal(10);
        expect((await run({ categories: ['index fund'], type: 'saving' })).total).to.equal(900);
    });

    it('gives a monthly average only over whole months that have entries', async () => {
        const { run, add } = await signUp('askaverage');
        await add([['Lunch', 30, 'food', '2026-03-15'], ['Lunch', 30, 'food', '2026-05-10'], ['Party', 999, 'food', '2026-12-31']]);
        const average = { measure: 'average_per_month', categories: ['food'] };
        // Two months from the first entry to today, not twelve, and nothing from the future.
        expect(await run({ ...average, period: 'last_12_months' })).to.deep.include({ value: 30, period: { from: '2026-03-15', to: '2026-05-14' } });
        const part = await run(average);
        expect(part.filter.measure).to.equal('total');
        expect(part.value).to.equal(30);
        expect((await run({ measure: 'latest', period: 'this_year' })).entries[0].description).to.equal('Lunch');
    });

    it('shows no date from 1970 when there is nothing yet', async () => {
        const { run } = await signUp('askempty');
        expect(await run({ period: 'all' })).to.deep.include({ value: null, period: { from: '2026-05-14', to: '2026-05-14' } });
    });

    it('works out each measure', async () => {
        const { run, add } = await signUp('askmeasure');
        await add(LEDGER);
        const value = async (over) => (await run(over)).value;
        expect(await value({ measure: 'count', categories: ['food'], period: 'all' })).to.equal(3);
        expect(await value({ measure: 'average_per_purchase', categories: ['food'], period: 'all' })).to.equal(26.67);
        expect(await value({ measure: 'average_per_month', categories: ['food'], period: '2026-04-05..2026-05-04' })).to.equal(68);
        const biggest = await run({ measure: 'biggest', period: 'last_month' });
        expect(biggest.entries[0].description).to.equal('New tyres');
        const latest = await run({ measure: 'latest', words: ['lunch'], period: 'all' });
        expect(latest.entries.map(e => e.description)).to.deep.equal(['Lunch', 'Scarf and lunch']);
        expect(latest.period).to.deep.equal({ from: '2026-04-05', to: '2026-05-14' });
        expect((await run({ measure: 'top_category', period: 'last_month' })).categories[0].name).to.equal('vehicle');
        expect(await run({ words: ['car'], period: 'all' })).to.deep.include({ value: null, count: 0, categories: [] });
        expect((await run({ words: ['.*'], period: 'all' })).count).to.equal(0);
    });

    it('says when the biggest one is a repeated payment, and finds the biggest that is not', async () => {
        const { run, add } = await signUp('askrepeats');
        await add([
            ['Pay rent', 900, 'rent/mortgage', '2026-02-01'], ['Pay rent', 1000, 'rent/mortgage', '2026-03-01'], ['pay  rent', 1000, 'rent/mortgage', '2026-04-01'], ['Pay rent', 1000, 'rent/mortgage', '2026-05-01'],
            ['Tyres', 200, 'vehicle', '2026-04-05'], ['Dinner', 250, 'food', '2026-04-06'], ['Dinner', 30, 'food', '2026-05-06'],
        ]);
        const year = await run({ measure: 'biggest', period: 'this_year' });
        expect(year).to.include({ value: 1000, times: 3 });
        expect(year.oneOff).to.include({ description: 'Tyres', amount: 200 });
        // One rent payment in the period, so nothing repeats.
        expect(await run({ measure: 'biggest' })).to.include({ value: 1000, times: 1, oneOff: null });
        expect(await run({ measure: 'biggest', categories: ['rent/mortgage'], period: 'this_year' })).to.include({ times: 3, oneOff: null });
        expect((await run({ measure: 'biggest', period: 'this_year', compare: 'last_year' })).times).to.equal(3);
        expect(await run({ period: 'this_year' })).to.not.have.any.keys('times', 'oneOff');
    });

    it('compares the same number of days while the month is running', async () => {
        const { run, add } = await signUp('askcompare');
        await add(LEDGER);
        const answer = await run({ categories: ['food'], compare: 'last_month' });
        expect(answer).to.deep.include({ total: 12, period: { from: '2026-05-01', to: '2026-05-14' } });
        expect(answer.compare).to.deep.equal({ period: { from: '2026-04-01', to: '2026-04-14' }, value: 18, total: 18, count: 1 });
        const whole = await run({ categories: ['food'], period: 'last_month', compare: '2026-03' });
        expect(whole.total).to.equal(68);
        expect(whole.compare.period).to.deep.equal({ from: '2026-03-01', to: '2026-03-31' });
    });

    it('says when it cannot answer, and refuses a bad question or filter', async () => {
        const { ask, call } = await signUp('askcannot');
        reply = () => Response.json({ success: true, result: { choices: [{ message: { content: '{"can_answer":false}' } }], usage: { prompt_tokens: 1, completion_tokens: 1 } } });
        expect((await ask('Should I buy a car?')).body.data).to.deep.equal({ status: 'cannot', answer: null, limit: 10, left: 9 });
        for (const question of ['', 'a', 'x'.repeat(201), { $ne: '' }, null]) expect(await call('post', '/api/ai/ask', { question })).to.have.status(400);
        for (const bad of [null, {}, filter({ categories: ['not mine'] }), filter({ categories: [{ $ne: '' }] }), filter({ period: { $gt: '' } })]) {
            expect(await call('post', '/api/ai/answer', { filter: bad })).to.have.status(400);
        }
        expect(sent).to.have.length(1);
    });

    it('never reads the entries of another user', async () => {
        const mine = await signUp('askmine');
        const other = await signUp('askother');
        await other.add(LEDGER);
        expect(await mine.run({ period: 'all' })).to.deep.include({ count: 0, entries: [] });
    });

    it('gives the question back when the AI fails, up to a point', async () => {
        const { ask } = await signUp('askfail');
        reply = () => Response.json({ success: false, errors: [{ code: 3040 }] }, { status: 429 });
        const failed = await ask('secret words');
        expect(failed).to.have.status(502);
        expect(failed.body.code).to.equal('AI_FAILED');
        expect((await AiUsage.findOne({ user: { $ne: null } }).lean())).to.include({ requests: 0, attempts: 1 });
        await AiUsage.updateOne({ user: { $ne: null } }, { $set: { attempts: 30 } });
        expect((await ask()).body.code).to.equal('AI_LIMIT');
        expect(sent).to.have.length(1);
    });

    it('stops at the daily limit, except for a user marked in the database', async () => {
        const { ask, call, user } = await signUp('asklimit');
        await call('patch', '/api/profile/preferences', { aiUnlimited: true });
        await AiUsage.create({ user, day: new Date().toISOString().slice(0, 10), requests: 8, attempts: 8, expiresAt: new Date(Date.now() + 1e7) });
        const codes = (await Promise.all([ask(), ask(), ask(), ask()])).map(r => r.status).sort();
        expect(codes).to.deep.equal([200, 200, 429, 429]);
        await User.collection.updateOne({ _id: user }, { $set: { aiUnlimited: true } });
        expect((await call('get', '/api/ai/status')).body.data).to.include({ limit: null, left: null });
        expect(await ask()).to.have.status(200);
    });

    it('never passes the daily amount of the whole app, even in parallel', async () => {
        const people = [];
        for (const name of ['askone', 'asktwo', 'askthree']) people.push(await signUp(name));
        await AiUsage.create({ user: null, day: new Date().toISOString().slice(0, 10), neurons: keys.AI_DAILY_NEURONS - 50, expiresAt: new Date(Date.now() + 1e7) });
        // Slow enough that all three are waiting at once.
        const answer = reply;
        reply = async (body) => { await new Promise(done => { setTimeout(done, 400); }); return answer(body); };
        const results = await Promise.all(people.map(p => p.ask()));
        expect(results.map(r => r.status).sort()).to.deep.equal([200, 429, 429]);
        const refused = people[results.findIndex(r => r.status === 429)];
        expect(await AiUsage.findOne({ user: refused.user }).lean()).to.include({ requests: 0, attempts: 0 });
    });

    it('keeps the reserved amount when the answer does not say what it used', async () => {
        const { ask } = await signUp('askusage');
        reply = says({}, {});
        await ask();
        expect((await AiUsage.findOne({ user: null }).lean()).neurons).to.be.above(20);
    });

    it('removes what the old sorting saved', async () => {
        const { user } = await signUp('askold');
        const { db } = User.db;
        await db.collection('categorybreakdowns').insertOne({ user, labels: [{ key: 'lunch', group: 'Food' }] });
        await db.collection('preferences').updateOne({ user }, { $set: { aiEnabled: true } });
        const { removeCategorySorting } = require('../helpers/removeCategorySorting');
        await removeCategorySorting();
        await removeCategorySorting();
        expect(await db.listCollections({ name: 'categorybreakdowns' }).toArray()).to.have.length(0);
        expect(await db.collection('preferences').findOne({ user })).to.not.have.property('aiEnabled');
    });
});
