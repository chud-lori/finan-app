const chai = require('chai');
const chaiHttp = require('chai-http');
const { expect } = require('chai');
const bcrypt = require('bcrypt');
const crypto = require('crypto');
const { OAuth2Client } = require('google-auth-library');
const server = require('./server');
const limiter = require('../middleware/rateLimit');
const { findOrCreateGoogleUser } = require('../controllers/auth');
const PasswordReset = require('../models/passwordReset.model');
const Session = require('../models/session.model');
const User = require('../models/user.model');

chai.use(chaiHttp);

const makeUser = async (over = {}) => User.create({
    name: 'Existing', username: `u${Math.random().toString(36).slice(2, 8)}`,
    email: 'someone@example.com', password: await bcrypt.hash('password123', 10),
    emailVerified: false, tokenVersion: 0, ...over,
});

describe('Google sign-in linking onto an existing account', () => {
    it('retires a password set on an address its owner never proved', async () => {
        const squatted = await makeUser();

        await findOrCreateGoogleUser('google-sub-1', 'someone@example.com', 'Real Owner');

        const after = await User.findById(squatted._id).select('password googleId emailVerified tokenVersion');
        expect(after.password).to.equal(undefined);
        expect(after.googleId).to.equal('google-sub-1');
        expect(after.emailVerified).to.equal(true);
        expect(after.tokenVersion).to.equal(1);
    });

    it('leaves the password alone when the owner had already verified the address', async () => {
        const genuine = await makeUser({ emailVerified: true });

        await findOrCreateGoogleUser('google-sub-2', 'someone@example.com', 'Same Person', 'password123');

        const after = await User.findById(genuine._id).select('password googleId tokenVersion');
        expect(after.password).to.be.a('string');
        expect(after.googleId).to.equal('google-sub-2');
        expect(after.tokenVersion).to.equal(0);
    });

    it('returns the account already linked to that Google id without touching it', async () => {
        const linked = await makeUser({ emailVerified: true, googleId: 'google-sub-3' });

        const found = await findOrCreateGoogleUser('google-sub-3', 'someone@example.com', 'Same Person');

        expect(String(found._id)).to.equal(String(linked._id));
        const after = await User.findById(linked._id).select('password tokenVersion');
        expect(after.password).to.be.a('string');
        expect(after.tokenVersion).to.equal(0);
    });

    it('creates a fresh account when the address is unknown', async () => {
        const created = await findOrCreateGoogleUser('google-sub-4', 'newcomer@example.com', 'Newcomer');

        expect(created.googleId).to.equal('google-sub-4');
        expect(created.email).to.equal('newcomer@example.com');
    });
});

describe('POST /api/auth/google/verify for an account with a password', () => {
    const { verifyIdToken } = OAuth2Client.prototype;
    const EMAIL = 'someone@example.com';
    const SUB = 'google-sub-9';

    before(() => {
        OAuth2Client.prototype.verifyIdToken = async () => ({
            getPayload: () => ({ sub: SUB, email: 'Someone@Example.com', name: 'Google Name', email_verified: true }),
        });
    });
    after(() => { OAuth2Client.prototype.verifyIdToken = verifyIdToken; });
    beforeEach(() => limiter.clear(`login:${EMAIL}`));

    const google = (body = {}) => chai.request(server).post('/api/auth/google/verify').send({ credential: 'signed', ...body });
    const login = (password) => chai.request(server).post('/api/auth/login').send({ identifier: EMAIL, password });
    const stored = () => User.findOne({ email: EMAIL }).lean();

    // The limiter answers "allowed" under NODE_ENV=test and reads the variable on each call.
    const withLimits = async (run) => {
        process.env.NODE_ENV = 'production';
        try { return await run(); } finally { process.env.NODE_ENV = 'test'; }
    };

    it('asks for the password before the first link and signs nobody in', async () => {
        await makeUser({ emailVerified: true });

        const res = await google();

        expect(res).to.have.status(409);
        expect(res.body.code).to.equal('LINK_PASSWORD_REQUIRED');
        expect(res).to.not.have.header('set-cookie');
        expect((await stored()).googleId).to.equal(undefined);
        expect(await Session.countDocuments()).to.equal(0);
    });

    it('treats a password that is not text as missing', async () => {
        await makeUser({ emailVerified: true });
        for (const password of ['', 12345678, { $ne: null }, ['password123']]) {
            expect((await google({ password })).body.code).to.equal('LINK_PASSWORD_REQUIRED');
        }
        expect((await stored()).googleId).to.equal(undefined);
    });

    it('refuses a wrong password without linking', async () => {
        await makeUser({ emailVerified: true });

        const res = await google({ password: 'not-the-password' });

        expect(res).to.have.status(401);
        expect(res.body.code).to.equal('LINK_PASSWORD_INCORRECT');
        expect(res).to.not.have.header('set-cookie');
        expect((await stored()).googleId).to.equal(undefined);
    });

    it('links with the correct password, keeps it, and does not ask again', async () => {
        await makeUser({ emailVerified: true });

        expect(await google({ password: 'password123' })).to.have.status(200);
        expect((await stored()).googleId).to.equal(SUB);

        const again = await google();
        expect(again).to.have.status(200);
        expect(again).to.have.header('set-cookie');
        expect(await login('password123')).to.have.status(200);
    });

    it('signs in without a password on new, Google-only and unverified accounts', async () => {
        expect(await google()).to.have.status(200);

        await User.updateOne({ email: EMAIL }, { $unset: { googleId: 1 } });
        expect(await google()).to.have.status(200);

        await User.deleteMany({});
        await makeUser();
        expect(await google()).to.have.status(200);
        expect((await stored()).password).to.equal(undefined);
    });

    it('links with a password chosen through the reset email', async () => {
        const user = await makeUser({ emailVerified: true });
        const token = 'a'.repeat(64);
        await PasswordReset.create({
            user: user._id, tokenHash: crypto.createHash('sha256').update(token).digest('hex'),
            expiresAt: new Date(Date.now() + 60_000),
        });
        const reset = await chai.request(server).post('/api/auth/reset-password').send({ token, newPassword: 'chosen-again-1' });
        expect(reset).to.have.status(200);

        expect(await google({ password: 'password123' })).to.have.status(401);
        expect(await google({ password: 'chosen-again-1' })).to.have.status(200);
        expect((await stored()).googleId).to.equal(SUB);
    });

    it('shares one failure budget with password sign-in', async () => {
        await makeUser({ emailVerified: true });
        await withLimits(async () => {
            for (let i = 0; i < 3; i++) expect(await google({ password: 'wrong' })).to.have.status(401);
            for (let i = 0; i < 2; i++) expect(await login('wrong')).to.have.status(401);

            expect(await login('password123')).to.have.status(429);
            expect(await google({ password: 'password123' })).to.have.status(429);
            expect(await google()).to.have.status(409);
        });
        expect((await stored()).googleId).to.equal(undefined);
    });

    it('counts tries that arrive together against the same budget', async () => {
        await makeUser({ emailVerified: true });
        await withLimits(async () => {
            for (const attempt of [(password) => google({ password }), login]) {
                limiter.clear(`login:${EMAIL}`);
                const statuses = (await Promise.all(Array.from({ length: 9 }, () => attempt('wrong')))).map((r) => r.status);
                expect(statuses.filter((status) => status === 401)).to.have.length(5);
                expect(statuses.filter((status) => status === 429)).to.have.length(4);
            }
        });
    });

    it('spends nothing on a correct password', async () => {
        await makeUser({ emailVerified: true });
        await withLimits(async () => {
            for (let i = 0; i < 7; i++) expect(await login('password123')).to.have.status(200);
            expect(await google({ password: 'password123' })).to.have.status(200);
        });
        expect(limiter._buckets.get(`login:${EMAIL}`)).to.deep.equal([]);
    });

    it('starts a fresh budget after a password reset', async () => {
        const user = await makeUser({ emailVerified: true });
        const token = 'b'.repeat(64);
        await PasswordReset.create({
            user: user._id, tokenHash: crypto.createHash('sha256').update(token).digest('hex'),
            expiresAt: new Date(Date.now() + 60_000),
        });
        await withLimits(async () => {
            for (let i = 0; i < 5; i++) expect(await login('wrong')).to.have.status(401);
            expect(await chai.request(server).post('/api/auth/reset-password').send({ token, newPassword: 'chosen-again-1' })).to.have.status(200);
            expect(await google({ password: 'chosen-again-1' })).to.have.status(200);
        });
    });

    it('asks for the password before replacing another Google account', async () => {
        await makeUser({ emailVerified: true, googleId: 'google-sub-old' });

        expect(await google()).to.have.status(409);
        expect((await stored()).googleId).to.equal('google-sub-old');
        expect(await google({ password: 'password123' })).to.have.status(200);
        expect((await stored()).googleId).to.equal(SUB);
    });
});
