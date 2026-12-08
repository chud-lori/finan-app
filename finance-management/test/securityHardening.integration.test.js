// Regression cover for the hardening fixes: a login that answers in constant-ish time, a
// per-address throttle on resend-verification, and a bounded CSV error list.
const chai = require('chai');
const chaiHttp = require('chai-http');
const { expect } = require('chai');
const server = require('./server');
const User = require('../models/user.model');
const EmailVerification = require('../models/emailVerification.model');
const limiter = require('../middleware/rateLimit');

chai.use(chaiHttp);

describe('Security hardening', () => {
    describe('login enumeration timing', () => {
        // bcrypt at cost 10 dominates the response, so an unknown identifier that skipped it
        // answered roughly an order of magnitude faster and revealed which accounts exist.
        it('spends bcrypt time on an unknown identifier too', async () => {
            const creds = {
                name: 'Timing', username: 'timinguser',
                email: 'timing@example.com', password: 'password123',
            };
            await chai.request(server).post('/api/auth/register').send(creds);

            const timeOf = async (identifier) => {
                const started = process.hrtime.bigint();
                const res = await chai.request(server).post('/api/auth/login')
                    .send({ identifier, password: 'wrongpassword' });
                return { ms: Number(process.hrtime.bigint() - started) / 1e6, status: res.status };
            };

            const unknown = await timeOf('nosuchuser@example.com');
            const wrongPassword = await timeOf(creds.email);

            expect(unknown.status).to.equal(401);
            expect(wrongPassword.status).to.equal(401);
            // A lower bound rather than a comparison between the two, which would be flaky on a
            // loaded machine. Skipping bcrypt entirely lands near single-digit milliseconds.
            expect(unknown.ms).to.be.greaterThan(25);
        });
    });

    describe('resend verification throttle', () => {
        // The limiter is a deliberate no-op under NODE_ENV=test (middleware/rateLimit.js:64), and
        // flipping the env around a live request would arm the IP limiter too, so stub the
        // singleton the controller already holds and assert it is consulted at all.
        it('consults a per-address budget before touching the database', async () => {
            const creds = {
                name: 'Resend', username: 'resenduser',
                email: 'resend@example.com', password: 'password123',
            };
            await chai.request(server).post('/api/auth/register').send(creds);
            await User.updateOne({ email: creds.email }, { $set: { emailVerified: false } });
            await EmailVerification.deleteMany({});

            const seen = [];
            const realCheck = limiter.check;
            limiter.check = (key, max, windowMs) => {
                seen.push({ key, max, windowMs });
                return false;
            };

            let res;
            try {
                res = await chai.request(server)
                    .post('/api/auth/resend-verification').send({ email: creds.email });
            } finally {
                limiter.check = realCheck;
            }

            // 200 even when throttled: the throttle must not become an existence oracle.
            expect(res).to.have.status(200);
            const budget = seen.find(s => s.key === `resend-verify:${creds.email}`);
            expect(budget, 'resendVerification should consult a per-address budget').to.exist;
            expect(budget.max).to.equal(1);
            expect(budget.windowMs).to.equal(10 * 60 * 1000);
            // Refused means it short-circuited before issuing a token.
            expect(await EmailVerification.countDocuments({})).to.equal(0);
        });
    });

    describe('CSV import error list', () => {
        it('bounds the reported errors and still counts every failed row', async () => {
            const creds = {
                name: 'Csv', username: 'csvuser',
                email: 'csv@example.com', password: 'password123',
            };
            await chai.request(server).post('/api/auth/register').send(creds);
            const login = await chai.request(server).post('/api/auth/login')
                .send({ identifier: creds.email, password: creds.password });
            const cookie = login.headers['set-cookie'];

            // Every row fails the same way, so without a cap this returns one message per row.
            const ROWS = 500;
            const csv = ['Date & Time,Description,Category,Amount,Type']
                .concat(Array.from({ length: ROWS }, () => '2026-01-05 10:00:00,,food,10,expense'))
                .join('\n');

            const res = await chai.request(server)
                .post('/api/transaction/import/csv')
                .set('Cookie', cookie)
                .attach('files', Buffer.from(csv, 'utf8'), 'rows.csv');

            expect(res).to.have.status(200);
            const file = res.body.data.files[0];
            expect(file.failed).to.equal(ROWS);
            expect(file.errors.length).to.be.at.most(100);
            expect(file.errorsOmitted).to.equal(ROWS - file.errors.length);
            expect(res.body.data.totalSuccess).to.equal(0);
        });
    });
});
