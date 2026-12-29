const chai = require('chai');
const chaiHttp = require('chai-http');
const { expect } = require('chai');
const crypto = require('crypto');
const { OAuth2Client } = require('google-auth-library');
const server = require('./server');

const User              = require('../models/user.model');
const Session           = require('../models/session.model');
const OAuthToken        = require('../models/oauthToken.model');
const PasswordReset     = require('../models/passwordReset.model');
const EmailVerification = require('../models/emailVerification.model');

chai.use(chaiHttp);

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS  = 24 * HOUR_MS;

const CREDS = {
    name: 'Reset User',
    username: 'resetuser',
    email: 'reset@example.com',
    password: 'password123',
};

const OTHER_EMAIL = 'nobody-here@example.com';

// Mirrors hashToken in controllers/auth.js.
const hashToken = (raw) => crypto.createHash('sha256').update(raw).digest('hex');

const rawToken = () => crypto.randomBytes(32).toString('hex');

const register = async (creds) => {
    await chai.request(server).post('/api/auth/register').send(creds);
    const login = await chai.request(server)
        .post('/api/auth/login')
        .send({ identifier: creds.email, password: creds.password });
    return { cookie: login.headers['set-cookie'], userId: login.body.data.user.id };
};

// auth.js destructures the mailer at require time, so a test cannot capture the raw token.
// Tests that need plaintext plant the row forgotPassword would write and keep the plaintext.
const seedReset = (userId, raw, over = {}) => PasswordReset.create({
    user: userId,
    tokenHash: hashToken(raw),
    expiresAt: new Date(Date.now() + HOUR_MS),
    ...over,
});

const seedVerification = (userId, raw, over = {}) => EmailVerification.create({
    user: userId,
    tokenHash: hashToken(raw),
    expiresAt: new Date(Date.now() + DAY_MS),
    ...over,
});

const resetPassword = (token, newPassword) => chai.request(server)
    .post('/api/auth/reset-password')
    .send({ token, newPassword });

const login = (identifier, password) => chai.request(server)
    .post('/api/auth/login')
    .send({ identifier, password });

describe('Password reset & email verification flows', () => {
    let authCookie, userId;

    beforeEach(async () => {
        ({ cookie: authCookie, userId } = await register(CREDS));
    });

    describe('POST /api/auth/forgot-password', () => {
        // No throttle test: middleware/rateLimit.js#check returns true unconditionally
        // under NODE_ENV=test, so the per-email budget is unreachable over HTTP here.
        it('persists nothing but the hash, with a one-hour expiry', async () => {
            const res = await chai.request(server)
                .post('/api/auth/forgot-password')
                .send({ email: CREDS.email });

            expect(res).to.have.status(200);

            const rows = await PasswordReset.find({ user: userId }).lean();
            expect(rows).to.have.lengthOf(1);
            expect(Object.keys(rows[0])).to.have.members(['_id', '__v', 'user', 'tokenHash', 'expiresAt', 'used']);
            expect(rows[0].tokenHash).to.match(/^[a-f0-9]{64}$/);
            expect(rows[0].used).to.equal(false);

            const ttl = rows[0].expiresAt.getTime() - Date.now();
            expect(ttl).to.be.above(HOUR_MS - 60_000).and.to.be.at.most(HOUR_MS);
        });

        it('answers a registered and an unregistered address identically', async () => {
            const known = await chai.request(server)
                .post('/api/auth/forgot-password')
                .send({ email: CREDS.email });
            const unknown = await chai.request(server)
                .post('/api/auth/forgot-password')
                .send({ email: OTHER_EMAIL });

            expect(unknown.status).to.equal(known.status);
            expect(unknown.body).to.deep.equal(known.body);

            // Both branches really ran: only the registered address minted a token.
            expect(await PasswordReset.countDocuments({ user: userId })).to.equal(1);
            expect(await PasswordReset.countDocuments()).to.equal(1);
        });

        it('replaces the outstanding token instead of stacking a second one', async () => {
            await chai.request(server).post('/api/auth/forgot-password').send({ email: CREDS.email });
            const first = await PasswordReset.findOne({ user: userId }).lean();

            await chai.request(server).post('/api/auth/forgot-password').send({ email: CREDS.email });
            const rows = await PasswordReset.find({ user: userId }).lean();

            expect(rows).to.have.lengthOf(1);
            expect(rows[0].tokenHash).to.not.equal(first.tokenHash);
        });

        it('returns 400 when no email is supplied', async () => {
            const res = await chai.request(server).post('/api/auth/forgot-password').send({});

            expect(res).to.have.status(400);
            expect(res.body.message).to.equal('Email is required');
        });
    });

    describe('POST /api/auth/reset-password', () => {
        it('accepts a valid token, and the new password replaces the old one', async () => {
            const raw = rawToken();
            await seedReset(userId, raw);

            const res = await resetPassword(raw, 'brandnewpass1');

            expect(res).to.have.status(200);
            expect(res.body.status).to.equal(1);

            const withNew = await login(CREDS.email, 'brandnewpass1');
            expect(withNew).to.have.status(200);

            const withOld = await login(CREDS.email, CREDS.password);
            expect(withOld).to.have.status(401);
            expect(withOld.body.message).to.equal('Invalid credentials');
        });

        it('keeps the raw token out of the collection and marks the row used', async () => {
            const raw = rawToken();
            await seedReset(userId, raw);

            expect((await resetPassword(raw, 'brandnewpass1'))).to.have.status(200);

            const rows = await PasswordReset.find({}).lean();
            expect(rows).to.have.lengthOf(1);
            expect(rows[0].used).to.equal(true);
            expect(JSON.stringify(rows)).to.not.include(raw);
        });

        it('refuses the stored hash itself, because the lookup hashes what the caller sends', async () => {
            const raw = rawToken();
            await seedReset(userId, raw);
            const stored = await PasswordReset.findOne({ user: userId }).lean();

            const res = await resetPassword(stored.tokenHash, 'brandnewpass1');

            expect(res).to.have.status(400);
            expect(await login(CREDS.email, CREDS.password)).to.have.status(200);
        });

        it('refuses a token that has already been spent', async () => {
            const raw = rawToken();
            await seedReset(userId, raw);

            expect(await resetPassword(raw, 'brandnewpass1')).to.have.status(200);

            const replay = await resetPassword(raw, 'thirdpassword1');
            expect(replay).to.have.status(400);
            expect(replay.body.message).to.equal('Invalid or expired reset link. Please request a new one.');

            // The replay changed nothing: the first new password still works.
            expect(await login(CREDS.email, 'brandnewpass1')).to.have.status(200);
            expect(await login(CREDS.email, 'thirdpassword1')).to.have.status(401);
        });

        it('refuses an expired token', async () => {
            const raw = rawToken();
            await seedReset(userId, raw, { expiresAt: new Date(Date.now() - 1000) });

            const res = await resetPassword(raw, 'brandnewpass1');

            expect(res).to.have.status(400);
            expect(res.body.message).to.equal('Invalid or expired reset link. Please request a new one.');
            expect(await login(CREDS.email, CREDS.password)).to.have.status(200);
        });

        it('refuses an unknown or malformed token', async () => {
            const unknown = await resetPassword(rawToken(), 'brandnewpass1');
            expect(unknown).to.have.status(400);

            const malformed = await resetPassword('not-a-token', 'brandnewpass1');
            expect(malformed).to.have.status(400);

            expect(await login(CREDS.email, CREDS.password)).to.have.status(200);
        });

        it('requires both fields and a password of at least 8 characters', async () => {
            const raw = rawToken();
            await seedReset(userId, raw);

            const noToken = await resetPassword(undefined, 'brandnewpass1');
            expect(noToken).to.have.status(400);
            expect(noToken.body.message).to.equal('Token and new password are required');

            const short = await resetPassword(raw, 'short1');
            expect(short).to.have.status(400);
            expect(short.body.message).to.equal('Password must be at least 8 characters');

            const row = await PasswordReset.findOne({ user: userId }).lean();
            expect(row.used).to.equal(false);
        });

        it('revokes every live session and connector token', async () => {
            const raw = rawToken();
            await seedReset(userId, raw);
            await OAuthToken.create({
                tokenHash: hashToken('connector-access'),
                type: 'access',
                user: userId,
                clientId: 'client-1',
                pairId: 'pair-1',
                resource: 'http://localhost:3000/mcp',
                expiresAt: new Date(Date.now() + HOUR_MS),
            });

            // The cookie has to work first, or its later rejection proves nothing.
            expect(await chai.request(server).get('/api/auth/check').set('Cookie', authCookie)).to.have.status(200);

            expect(await resetPassword(raw, 'brandnewpass1')).to.have.status(200);

            const after = await chai.request(server).get('/api/auth/check').set('Cookie', authCookie);
            expect(after).to.have.status(403);

            expect(await Session.countDocuments({ user: userId })).to.equal(0);
            expect((await User.findById(userId).lean()).tokenVersion).to.equal(1);

            const connector = await OAuthToken.findOne({ user: userId }).lean();
            expect(connector.revokedAt).to.be.instanceOf(Date);
        });
    });

    describe('a sign-in that overlaps a sign-out of every device', () => {
        const { create } = Session;
        const { updateMany } = OAuthToken;
        const { verifyIdToken } = OAuth2Client.prototype;
        afterEach(() => {
            Session.create = create;
            OAuthToken.updateMany = updateMany;
            OAuth2Client.prototype.verifyIdToken = verifyIdToken;
        });

        // Runs `change` after the credential was accepted and before its session is saved.
        const beforeSessionIsSaved = (change) => {
            Session.create = async function (...args) {
                Session.create = create;
                expect(await change()).to.have.status(200);
                return create.apply(this, args);
            };
        };

        const expectRefused = async (res) => {
            expect(res).to.have.status(409);
            expect(res).to.not.have.header('set-cookie');
            expect(res.body.message).to.equal('Your account changed while you were signing in. Please try again.');
            expect(await Session.countDocuments({ user: userId })).to.equal(0);
        };

        const changePassword = () => chai.request(server).patch('/api/auth/password').set('Cookie', authCookie)
            .send({ currentPassword: CREDS.password, newPassword: 'brandnewpass1' });
        const logoutAll = () => chai.request(server).post('/api/auth/logout-all').set('Cookie', authCookie);

        it('is refused after a password change, and the new password works', async () => {
            beforeSessionIsSaved(changePassword);
            await expectRefused(await login(CREDS.email, CREDS.password));
            expect(await login(CREDS.email, 'brandnewpass1')).to.have.status(200);
        });

        it('is refused after a password reset', async () => {
            const raw = rawToken();
            await seedReset(userId, raw);
            beforeSessionIsSaved(() => resetPassword(raw, 'brandnewpass1'));
            await expectRefused(await login(CREDS.email, CREDS.password));
        });

        it('is refused with Google too', async () => {
            await User.updateOne({ _id: userId }, { googleId: 'google-sub-race' });
            OAuth2Client.prototype.verifyIdToken = async () => ({
                getPayload: () => ({ sub: 'google-sub-race', email: CREDS.email, name: CREDS.name, email_verified: true }),
            });
            beforeSessionIsSaved(logoutAll);
            await expectRefused(await chai.request(server).post('/api/auth/google/verify').send({ credential: 'signed' }));
        });

        it('is refused when it finishes while the sign-out is still running', async () => {
            let reached, release;
            const waiting = new Promise((resolve) => { reached = resolve; });
            const released = new Promise((resolve) => { release = resolve; });
            Session.create = async function (...args) {
                Session.create = create;
                reached();
                await released;
                return create.apply(this, args);
            };
            const signIn = login(CREDS.email, CREDS.password).then((res) => res);
            await waiting;

            // The sessions are already deleted when the connector tokens are revoked.
            OAuthToken.updateMany = async function (...args) {
                OAuthToken.updateMany = updateMany;
                release();
                await signIn;
                return updateMany.apply(this, args);
            };
            expect(await logoutAll()).to.have.status(200);
            await expectRefused(await signIn);
        });

        it('leaves an account without a stored version able to sign in', async () => {
            await User.collection.updateOne({ email: CREDS.email }, { $unset: { tokenVersion: 1 } });
            expect(await login(CREDS.email, CREDS.password)).to.have.status(200);
        });
    });

    describe('GET /api/auth/verify-email/:token', () => {
        beforeEach(async () => {
            // Register auto-verifies under NODE_ENV=test, so unverify to reach the real flow.
            await User.findByIdAndUpdate(userId, { emailVerified: false });
        });

        it('verifies the address once and consumes the token', async () => {
            const raw = rawToken();
            await seedVerification(userId, raw);

            const res = await chai.request(server).get(`/api/auth/verify-email/${raw}`);

            expect(res).to.have.status(200);
            expect((await User.findById(userId).lean()).emailVerified).to.equal(true);
            expect(await EmailVerification.countDocuments({ user: userId })).to.equal(0);

            const replay = await chai.request(server).get(`/api/auth/verify-email/${raw}`);
            expect(replay).to.have.status(400);
            expect(replay.body.message).to.equal('Invalid or expired verification link. Please request a new one.');
        });

        it('refuses an expired or unknown token and leaves the address unverified', async () => {
            const expired = rawToken();
            await seedVerification(userId, expired, { expiresAt: new Date(Date.now() - 1000) });

            expect(await chai.request(server).get(`/api/auth/verify-email/${expired}`)).to.have.status(400);
            expect(await chai.request(server).get(`/api/auth/verify-email/${rawToken()}`)).to.have.status(400);

            expect((await User.findById(userId).lean()).emailVerified).to.equal(false);
        });

        it('refuses the stored hash itself, because the lookup hashes what the caller sends', async () => {
            const raw = rawToken();
            await seedVerification(userId, raw);
            const stored = await EmailVerification.findOne({ user: userId }).lean();

            const res = await chai.request(server).get(`/api/auth/verify-email/${stored.tokenHash}`);

            expect(res).to.have.status(400);
            expect((await User.findById(userId).lean()).emailVerified).to.equal(false);
        });

        it('gates login on EMAIL_NOT_VERIFIED until the token is redeemed', async () => {
            const raw = rawToken();
            await seedVerification(userId, raw);

            const before = await login(CREDS.email, CREDS.password);
            expect(before).to.have.status(403);
            expect(before.body.code).to.equal('EMAIL_NOT_VERIFIED');

            expect(await chai.request(server).get(`/api/auth/verify-email/${raw}`)).to.have.status(200);

            expect(await login(CREDS.email, CREDS.password)).to.have.status(200);
        });
    });

    describe('POST /api/auth/resend-verification', () => {
        it('persists nothing but the hash, with a 24-hour expiry', async () => {
            await User.findByIdAndUpdate(userId, { emailVerified: false });

            const res = await chai.request(server)
                .post('/api/auth/resend-verification')
                .send({ email: CREDS.email });

            expect(res).to.have.status(200);

            const rows = await EmailVerification.find({ user: userId }).lean();
            expect(rows).to.have.lengthOf(1);
            expect(Object.keys(rows[0])).to.have.members(['_id', '__v', 'user', 'tokenHash', 'expiresAt']);
            expect(rows[0].tokenHash).to.match(/^[a-f0-9]{64}$/);

            const ttl = rows[0].expiresAt.getTime() - Date.now();
            expect(ttl).to.be.above(DAY_MS - 60_000).and.to.be.at.most(DAY_MS);
        });

        it('answers an unverified, a verified and an unknown address identically', async () => {
            await User.findByIdAndUpdate(userId, { emailVerified: false });
            const unverified = await chai.request(server)
                .post('/api/auth/resend-verification')
                .send({ email: CREDS.email });

            await User.findByIdAndUpdate(userId, { emailVerified: true });
            const verified = await chai.request(server)
                .post('/api/auth/resend-verification')
                .send({ email: CREDS.email });

            const unknown = await chai.request(server)
                .post('/api/auth/resend-verification')
                .send({ email: OTHER_EMAIL });

            expect(verified.status).to.equal(unverified.status);
            expect(verified.body).to.deep.equal(unverified.body);
            expect(unknown.status).to.equal(unverified.status);
            expect(unknown.body).to.deep.equal(unverified.body);

            // Only the unverified call minted a token, so the three replies really differ underneath.
            expect(await EmailVerification.countDocuments()).to.equal(1);
        });

        it('replaces the outstanding token instead of stacking a second one', async () => {
            await User.findByIdAndUpdate(userId, { emailVerified: false });

            await chai.request(server).post('/api/auth/resend-verification').send({ email: CREDS.email });
            const first = await EmailVerification.findOne({ user: userId }).lean();

            await chai.request(server).post('/api/auth/resend-verification').send({ email: CREDS.email });
            const rows = await EmailVerification.find({ user: userId }).lean();

            expect(rows).to.have.lengthOf(1);
            expect(rows[0].tokenHash).to.not.equal(first.tokenHash);
        });

        it('returns 400 when no email is supplied', async () => {
            const res = await chai.request(server).post('/api/auth/resend-verification').send({});

            expect(res).to.have.status(400);
            expect(res.body.message).to.equal('Email is required');
        });
    });

    describe('DELETE /api/auth/account', () => {
        const remove = (body) => chai.request(server).delete('/api/auth/account').set('Cookie', authCookie).send(body);

        it('keeps the account and the session when the current password is missing or wrong', async () => {
            for (const currentPassword of [undefined, '', 12345678, { $ne: null }, 'not-the-password']) {
                expect(await remove({ currentPassword })).to.have.status(400);
            }
            expect(await User.countDocuments({ _id: userId })).to.equal(1);
            expect(await chai.request(server).get('/api/auth/check').set('Cookie', authCookie)).to.have.status(200);
        });

        it('deletes the account with the current password', async () => {
            expect(await remove({ currentPassword: CREDS.password })).to.have.status(200);
            expect(await User.countDocuments({ _id: userId })).to.equal(0);
        });

        it('asks a Google-only account for no password', async () => {
            await User.updateOne({ _id: userId }, { $set: { googleId: 'google-sub' }, $unset: { password: 1 } });
            expect(await remove()).to.have.status(200);
            expect(await User.countDocuments({ _id: userId })).to.equal(0);
        });
    });
});
