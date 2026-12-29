// Cloudflare is replaced by a stand-in; everything else is the real app and database.
const chai = require('chai');
const chaiHttp = require('chai-http');
const { expect } = require('chai');
const server = require('./server');
const keys = require('../config/keys');
const User = require('../models/user.model');
const Category = require('../models/category.model');
const Transaction = require('../models/transaction.model');
const AiUsage = require('../models/aiUsage.model');

chai.use(chaiHttp);

const realFetch = globalThis.fetch;
let sent;
let reply;

const says = (content) => () => Response.json({ success: true, result: { choices: [{ message: { content: JSON.stringify(content) } }], usage: { prompt_tokens: 300, completion_tokens: 10 } } });

const signUp = async (name, { on = true } = {}) => {
    const creds = { name, username: name, email: `${name}@example.com`, password: 'password123' };
    await chai.request(server).post('/api/auth/register').send(creds);
    const login = await chai.request(server).post('/api/auth/login').send({ identifier: creds.email, password: creds.password });
    const cookie = login.headers['set-cookie'];
    const user = (await User.findOne({ username: name }).lean())._id;
    await Category.deleteMany({ user });
    await Category.insertMany([['food', 'expense'], ['Toys', 'expense'], ['salary', 'income']].map(([cat, type]) => ({ user, name: cat, type })), { ordered: true });
    if (on) await chai.request(server).patch('/api/profile/preferences').set('Cookie', cookie).send({ aiQuestions: true });
    return { user, guess: (description, type = 'expense') => chai.request(server).post('/api/ai/category').set('Cookie', cookie).send({ description, type }) };
};

describe('Category for a new entry', () => {
    beforeEach(() => {
        Object.assign(keys, { CF_AI_ACCOUNT_ID: 'account', CF_AI_API_TOKEN: 'test-token' });
        sent = [];
        reply = says({ category: 2 });
        globalThis.fetch = async (url, options) => {
            if (!String(url).startsWith('https://api.cloudflare.com/')) return realFetch(url, options);
            sent.push(JSON.parse(options.body));
            return reply();
        };
    });
    afterEach(() => {
        globalThis.fetch = realFetch;
        Object.assign(keys, { CF_AI_ACCOUNT_ID: undefined, CF_AI_API_TOKEN: undefined });
    });

    it('uses known words without AI, also when AI is off or not set up', async () => {
        const { guess } = await signUp('catwords', { on: false });
        expect((await guess('makan siang di kantor')).body.data).to.deep.equal({ category: 'food', byAi: false });
        expect((await guess('wooden blocks')).body.data).to.deep.equal({ category: null, byAi: false });
        keys.CF_AI_API_TOKEN = undefined;
        expect((await guess('lunch')).body.data.category).to.equal('food');
        expect(await guess('wooden blocks')).to.have.status(200);
        expect(sent).to.have.length(0);
    });

    it('asks the AI only for the category, with no number, and saves nothing', async () => {
        const { guess, user } = await signUp('catai');
        expect((await guess('wooden blocks 25rb 12/12')).body.data).to.deep.equal({ category: 'toys', byAi: true });
        expect(sent).to.have.length(1);
        expect(sent[0].messages[1].content).to.equal('Categories for money spent or saved: 1 food, 2 toys\nBEGIN\nwooden blocks\nEND');
        expect(await AiUsage.findOne({ user }).lean()).to.include({ requests: 1 });
        expect(await Category.countDocuments({ user })).to.equal(3);
        expect(await Transaction.countDocuments({ user })).to.equal(0);
    });

    it('leaves the category empty when the AI picks nothing or something unknown', async () => {
        const { guess } = await signUp('catnone');
        for (const category of [0, 3, 99]) {
            reply = says({ category });
            expect((await guess('wooden blocks')).body.data).to.deep.equal({ category: null, byAi: false });
        }
    });

    it('leaves it empty and gives the request back when the AI fails', async () => {
        const { guess, user } = await signUp('catfail');
        reply = () => Response.json({ success: false }, { status: 500 });
        const failed = await guess('wooden blocks');
        expect(failed).to.have.status(200);
        expect(failed.body.data.category).to.equal(null);
        expect(await AiUsage.findOne({ user }).lean()).to.include({ requests: 0, attempts: 1 });
    });

    it('stops at the same daily limits as questions', async () => {
        const { guess, user } = await signUp('catlimit');
        const day = new Date().toISOString().slice(0, 10);
        const expiresAt = new Date(Date.now() + 1e7);
        await AiUsage.create({ user, day, requests: keys.AI_USER_DAILY_LIMIT, attempts: 10, expiresAt });
        expect((await guess('wooden blocks')).body.data.category).to.equal(null);
        await AiUsage.updateOne({ user }, { $set: { requests: 0 } });
        await AiUsage.updateOne({ user: null, day }, { $set: { neurons: keys.AI_DAILY_NEURONS, expiresAt } }, { upsert: true });
        expect((await guess('wooden blocks')).body.data.category).to.equal(null);
        expect(sent).to.have.length(0);
    });

    it('refuses a bad request and a signed-out one, never with 403', async () => {
        const { guess } = await signUp('catbad');
        for (const [description, type] of [['', 'expense'], [' ', 'expense'], [{ $ne: '' }, 'expense'], ['x'.repeat(501), 'expense'], ['lunch', 'other'], ['lunch', { $ne: '' }]]) {
            expect(await guess(description, type)).to.have.status(400);
        }
        expect(await chai.request(server).post('/api/ai/category').send({ description: 'lunch', type: 'expense' })).to.have.status(401);
    });
});
