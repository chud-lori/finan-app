const chai = require('chai');
const chaiHttp = require('chai-http');
const { expect } = require('chai');
const { spawn } = require('child_process');
const http = require('http');
const path = require('path');
const mongoose = require('mongoose');
const Sentry = require('@sentry/node');
const { OAuth2Client } = require('google-auth-library');
const server = require('./server');

const logger = require('../helpers/logger');
const OAuthToken = require('../models/oauthToken.model');
const Category = require('../models/category.model');
const Session = require('../models/session.model');
const Transaction = require('../models/transaction.model');
const User = require('../models/user.model');
const { hashToken } = require('../helpers/oauth');

chai.use(chaiHttp);

const ID = String(new mongoose.Types.ObjectId());
const ENTRY = { description: 'Lunch', amount: 5, category: 'food', type: 'expense', time: '2026-01-05T10:00:00', transaction_timezone: 'UTC' };

const signIn = async () => {
    const creds = { name: 'Reports', username: 'reports', email: 'reports@example.com', password: 'password123' };
    await chai.request(server).post('/api/auth/register').send(creds);
    const res = await chai.request(server).post('/api/auth/login').send({ identifier: creds.email, password: creds.password });
    return res.headers['set-cookie'];
};

const call = (cookie, [method, url, body]) => {
    const req = chai.request(server)[method](url).set('Cookie', cookie);
    return body ? req.send(body) : req;
};

// Every database call fails except the session lookup that lets the request in.
const withDatabaseDown = async (run) => {
    const refuse = () => Promise.reject(new Error('private detail'));
    const patches = [
        [mongoose.Query.prototype, 'exec', (original) => function exec(...args) {
            return this.model === Session && this.op === 'findOne' ? original.apply(this, args) : refuse();
        }],
        [mongoose.Aggregate.prototype, 'exec', () => refuse],
        [mongoose.mongo.Collection.prototype, 'insertOne', () => refuse],
    ];
    const originals = patches.map(([target, name, make]) => {
        const original = target[name];
        target[name] = make(original);
        return () => { target[name] = original; };
    });
    try { return await run(); } finally { originals.forEach((restore) => restore()); }
};

describe('Reporting a failed request', () => {
    const reported = [];
    const logged = [];
    const originalError = logger.error;

    before(() => {
        Sentry.init({
            dsn: 'https://key@errors.example/1',
            defaultIntegrations: false,
            beforeSend: (event) => { reported.push(event); return null; },
        });
        logger.error = (message) => { logged.push(String(message)); };
    });

    beforeEach(() => { reported.length = 0; logged.length = 0; });

    after(async () => {
        logger.error = originalError;
        await Sentry.close();
    });

    const REQUESTS = [
        ['post', '/api/goal/add', { description: 'Trip', price: 100 }],
        ['get', '/api/goal/goals'],
        ['get', `/api/goal/goal/${ID}`],
        ['patch', `/api/goal/${ID}`, { savedAmount: 5 }],
        ['delete', `/api/goal/${ID}`],
        ['post', '/api/category/classify-all'],
        ['post', '/api/category/repair-types'],
        ['get', '/api/category/group-summary'],
        ['get', '/api/category'],
        ['patch', `/api/category/${ID}/group`, { group: 'savings' }],
        ['patch', `/api/category/${ID}/rename`, { name: 'meals' }],
        ['delete', `/api/category/${ID}`],
        ['get', '/api/group-budget'],
        ['put', '/api/group-budget/essential', { amount: 5 }],
        ['get', '/api/recommendations'],
        ['post', '/api/recommendations/allocate', { goalId: ID, amount: 5, source: 'surplus', sourceKey: '2026-01' }],
        ['get', '/api/recommendations/windfall'],
        ['get', '/api/recommendations/zakat'],
        ['get', '/api/profile'],
        ['patch', '/api/profile/identity', { name: 'New' }],
        ['patch', '/api/profile/preferences', { currency: 'USD' }],
        ['get', '/api/profile/export'],
        ['put', '/api/profile/balance', { amount: 5 }],
        ['post', '/api/profile/reconcile-balance'],
        ['get', '/api/gamification/summary'],
        ['get', '/api/insights/dismissals'],
        ['post', '/api/insights/dismissals', { kind: 'category-change', subject: 'food', reason: 'expected' }],
        ['delete', `/api/insights/dismissals/${ID}`],
        ['get', '/api/networth'],
        ['put', '/api/networth', { assets: [] }],
        ['get', '/api/networth/history'],
        ['get', '/api/projects'],
        ['post', '/api/projects', { name: 'Trip', startDate: '2026-01-01' }],
        ['patch', `/api/projects/${ID}`, { name: 'Trip' }],
        ['delete', `/api/projects/${ID}`],
        ['post', `/api/projects/${ID}/tag`, { transactionIds: [ID] }],
        ['delete', `/api/projects/${ID}/tag/${ID}`],
        ['post', '/api/transaction', ENTRY],
        ['get', '/api/transaction'],
        ['get', '/api/transaction/date/2026-01-05'],
        ['get', '/api/transaction/range/2026-01-01/2026-01-31'],
        ['patch', `/api/transaction/${ID}`, { amount: 6 }],
        ['delete', `/api/transaction/${ID}`],
        ['post', '/api/transaction/recommendation', { monthly: 100, spend: 5 }],
        ['get', '/api/transaction/category'],
        ['get', '/api/transaction/category/suggestions'],
        ['get', '/api/transaction/descriptions'],
        ['get', '/api/transaction/analytics'],
        ['get', '/api/transaction/merchants'],
        ['get', '/api/transaction/anomalies'],
        ['get', '/api/transaction/explain'],
        ['get', '/api/transaction/recurring'],
        ['get', '/api/transaction/recap'],
        ['get', '/api/transaction/recap/year'],
        ['get', '/api/transaction/year-over-year'],
        ['get', '/api/transaction/runway'],
        ['get', '/api/transaction/active-months'],
        ['put', '/api/transaction/budget/2026-01', { amount: 5 }],
        ['get', '/api/transaction/ml-insights'],
        ['post', '/api/transaction/ml-insights/refresh'],
        ['patch', '/api/auth/password', { currentPassword: 'password123', newPassword: 'password456' }],
        ['post', '/api/auth/logout'],
        ['post', '/api/auth/logout-all'],
        ['get', '/api/auth/sessions'],
        ['delete', `/api/auth/sessions/${ID}`],
        ['get', '/api/auth/connectors'],
        ['delete', `/api/auth/connectors/${ID}`],
        ['delete', '/api/auth/account'],
    ];

    // Reached without a session, so the report names no user. The last value is the reply they already gave.
    const SIGNED_OUT_REQUESTS = [
        ['post', '/api/auth/register', { name: 'New', username: 'newuser', email: 'new@example.com', password: 'password123' }, 500],
        ['post', '/api/auth/login', { identifier: 'new@example.com', password: 'password123' }, 500],
        ['post', '/api/auth/forgot-password', { email: 'new@example.com' }, 200],
        ['post', '/api/auth/resend-verification', { email: 'new@example.com' }, 200],
        ['post', '/api/auth/reset-password', { token: 'abc', newPassword: 'password456' }, 500],
        ['get', '/api/auth/verify-email/abc', undefined, 500],
        ['get', '/oauth/authorize?client_id=abc', undefined, 500],
        ['post', '/oauth/authorize', { client_id: 'abc' }, 500],
        ['post', '/oauth/token', { client_id: 'abc' }, 500],
        ['post', '/oauth/register', { redirect_uris: ['https://client.example/cb'] }, 500],
        ['post', '/oauth/revoke', { token: 'abc' }, 200],
    ];

    it('logs it, reports it once and answers without internal text', async () => {
        const cookie = await signIn();
        const { _id } = await User.findOne().lean();
        for (const request of REQUESTS) {
            const name = `${request[0]} ${request[1]}`;
            reported.length = 0;
            logged.length = 0;
            const res = await withDatabaseDown(() => call(cookie, request));

            expect(res, name).to.have.status(500);
            expect(Object.keys(res.body), name).to.deep.equal(['status', 'message']);
            expect(res.text, name).to.not.include('private detail');
            expect(reported.map((e) => e.exception.values[0].value), name).to.deep.equal(['private detail']);
            expect(reported[0].user, name).to.deep.equal({ id: String(_id) });
            expect(logged.some((line) => line.includes('private detail')), name).to.equal(true);
        }
    });

    it('reports the sign-in and connector routes once, with the reply they already gave', async () => {
        for (const [method, url, body, status] of SIGNED_OUT_REQUESTS) {
            const name = `${method} ${url}`;
            reported.length = 0;
            logged.length = 0;
            const res = await withDatabaseDown(() => call('', [method, url, body]));

            expect(res, name).to.have.status(status);
            expect(res.text, name).to.not.include('private detail');
            expect(reported.map((e) => e.exception.values[0].value), name).to.deep.equal(['private detail']);
            expect(logged.some((line) => line.includes('private detail')), name).to.equal(true);
        }
    });

    it('reports a failed CSV import once', async () => {
        const cookie = await signIn();
        const res = await withDatabaseDown(() => chai.request(server).post('/api/transaction/import/csv').set('Cookie', cookie)
            .attach('files', Buffer.from('Date,Description,Category,Type,Amount\n2026-01-05,Lunch,food,expense,5\n'), 'a.csv'));
        expect(res).to.have.status(500);
        expect(reported.map((e) => e.exception.values[0].value)).to.deep.equal(['private detail']);
    });

    it('reports a failed Google sign-in, but not a refused credential', async () => {
        const { verifyIdToken } = OAuth2Client.prototype;
        const send = () => call('', ['post', '/api/auth/google/verify', { credential: 'abc' }]);
        try {
            OAuth2Client.prototype.verifyIdToken = () => Promise.reject(new Error('Wrong number of segments in token'));
            expect(await send()).to.have.status(401);
            expect(reported).to.have.length(0);

            OAuth2Client.prototype.verifyIdToken = () => Promise.reject(new mongoose.Error('private detail'));
            expect(await send()).to.have.status(500);
            expect(reported).to.have.length(1);
        } finally { OAuth2Client.prototype.verifyIdToken = verifyIdToken; }
    });

    it('answers 409 when an account is taken between the check and the save', async () => {
        const { save } = User.prototype;
        User.prototype.save = () => Promise.reject(Object.assign(new Error('duplicate key'), { code: 11000 }));
        let res;
        try {
            res = await call('', ['post', '/api/auth/register', { name: 'New', username: 'newuser', email: 'new@example.com', password: 'password123' }]);
        } finally { User.prototype.save = save; }
        expect(res).to.have.status(409);
        expect(reported).to.have.length(0);
    });

    it('names the route in the report, not the address that was asked for', async () => {
        const cookie = await signIn();
        await withDatabaseDown(() => call(cookie, ['delete', `/api/goal/${ID}`]));
        expect(reported[0].tags.where).to.equal('DELETE /api/goal/:id');
        expect(logged.join('')).to.not.include(ID);
    });

    it('reports a failed session lookup', async () => {
        const cookie = await signIn();
        const original = Session.findOne;
        Session.findOne = () => ({ lean: () => Promise.reject(new Error('private detail')) });
        let res;
        try { res = await call(cookie, ['get', '/api/goal/goals']); } finally { Session.findOne = original; }
        expect(res).to.have.status(500);
        expect(res.body.message).to.equal('Auth check failed');
        expect(reported).to.have.length(1);
    });

    it('reports a failed connector tool', async () => {
        await signIn();
        const user = await User.findOne().lean();
        await OAuthToken.create({
            user: user._id, clientId: 'c', tokenHash: hashToken('raw'), type: 'access', pairId: 'p', scope: ['finan:read'],
            resource: (await chai.request(server).get('/.well-known/oauth-protected-resource/mcp')).body.resource,
            expiresAt: new Date(Date.now() + 60_000), lastUsedAt: new Date(),
        });
        const find = Transaction.find;
        Transaction.find = () => { throw new Error('private detail'); };
        let res;
        try {
            res = await chai.request(server).post('/mcp').set('Authorization', 'Bearer raw')
                .send({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'list_transactions', arguments: {} } });
        } finally { Transaction.find = find; }
        expect(res.body.result.isError).to.equal(true);
        expect(res.text).to.not.include('private detail');
        expect(reported).to.have.length(1);
    });

    it('answers 400 for a value it cannot read, and does not report it', async () => {
        const cookie = await signIn();
        await call(cookie, ['post', '/api/transaction', ENTRY]);
        const entryId = (await Transaction.findOne().lean())._id;
        const categoryId = (await Category.findOne().lean())._id;
        for (const request of [
            ['get', '/api/goal/goal/abc'],
            ['patch', '/api/goal/abc', { savedAmount: 5 }],
            ['delete', '/api/goal/abc'],
            ['patch', '/api/transaction/abc', { amount: 5 }],
            ['delete', '/api/transaction/abc'],
            ['get', '/api/transaction/date/abc'],
            ['get', '/api/transaction/range/2026-01-01/abc'],
            ['get', '/api/transaction?month=abc'],
            ['get', '/api/transaction/analytics?month=13'],
            ['get', '/api/category/group-summary?month=2026-13'],
            ['get', '/api/group-budget?month=2026-13'],
            ['get', '/api/profile/export?period=monthly&month=2026-13'],
            ...[{ toString: 1 }, [5], true].map((amount) => ['put', '/api/transaction/budget/2026-01', { amount }]),
            ...[{ toString: 1 }, 5, true].flatMap((value) => [
                ['patch', '/api/profile/identity', { name: value }],
                ['patch', '/api/profile/identity', { username: value }],
            ]),
            ...[{ amount: { toString: 1 } }, { amount: true }, { time: { toString: 1 } }, { time: ENTRY.time, transaction_timezone: { a: 1 } }]
                .map((patch) => ['patch', `/api/transaction/${entryId}`, patch]),
            ['patch', `/api/transaction/${entryId}`, { category: '<b></b>' }],
            ['patch', `/api/category/${categoryId}/rename`, { name: '<b></b>' }],
            ...[undefined, 5, { a: 1 }, ''].map((currentPassword) => ['patch', '/api/auth/password', { currentPassword, newPassword: 'password456' }]),
            ['patch', '/api/auth/password', { currentPassword: 'password123', newPassword: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] }],
            ...[{ a: 1 }, 5, ['abc']].map((token) => ['post', '/api/auth/reset-password', { token, newPassword: 'password456' }]),
        ]) {
            const res = await call(cookie, request);
            expect(res, `${request[1]} ${JSON.stringify(request[2])}`).to.have.status(400);
            expect(res.text, request[1]).to.not.include('Cast');
        }
        expect(await call(cookie, ['patch', '/api/profile/preferences', { timezone: { a: 1 }, currency: 'USD' }])).to.have.status(200);
        expect(reported).to.have.length(0);
    });

    it('ignores a query value that is not text', async () => {
        const cookie = await signIn();
        for (const url of ['/api/transaction?page[toString]=1', '/api/transaction/analytics?year[toString]=1', '/api/recommendations/zakat?nisab[toString]=1']) {
            expect(await call(cookie, ['get', url]), url).to.have.status(200);
        }
    });

    it('answers 409 when a username is taken between the check and the save', async () => {
        const cookie = await signIn();
        const original = User.findByIdAndUpdate;
        User.findByIdAndUpdate = () => { throw Object.assign(new Error('duplicate key'), { code: 11000 }); };
        let res;
        try { res = await call(cookie, ['patch', '/api/profile/identity', { username: 'taken' }]); } finally { User.findByIdAndUpdate = original; }
        expect(res).to.have.status(409);
    });
});

describe('Session last seen', () => {
    const MINUTE = 60_000;
    const seenAfterRequest = async (cookie, before) => {
        await Session.updateMany({}, { lastSeen: before });
        await call(cookie, ['get', '/api/goal/goals']);
        await new Promise((resolve) => setTimeout(resolve, 50));
        return (await Session.findOne().lean()).lastSeen.getTime();
    };

    it('is written at most every 5 minutes', async () => {
        const cookie = await signIn();
        const recent = new Date(Date.now() - 4 * MINUTE);
        expect(await seenAfterRequest(cookie, recent)).to.equal(recent.getTime());
        const old = new Date(Date.now() - 6 * MINUTE);
        expect(await seenAfterRequest(cookie, old)).to.be.above(Date.now() - MINUTE);
    });
});

describe('Flushing reports on shutdown', () => {
    // A stand-in for the report service: it records what arrives, and can be told never to answer.
    const startReceiver = async (answers) => {
        const received = [];
        const receiver = http.createServer((req, res) => {
            let body = '';
            req.on('data', (chunk) => { body += chunk; });
            req.on('end', () => { received.push({ body, at: Date.now() }); if (answers) res.end('{}'); });
        });
        await new Promise((resolve) => receiver.listen(0, '127.0.0.1', resolve));
        return { received, port: receiver.address().port, stop: () => { receiver.closeAllConnections(); receiver.close(); } };
    };

    const sentTo = (receiver) => receiver.received.map((r) => r.body).join('');

    const THROW = "setTimeout(() => { throw new Error('last report'); }, 10);";

    const runApp = (port, script, before = '') => new Promise((resolve) => {
        const child = spawn('bun', ['-e', `${before} const listener = require('./app.js').listen(0, '127.0.0.1', async () => { ${script} });`], {
            cwd: path.join(__dirname, '..'),
            stdio: 'ignore',
            env: {
                PATH: process.env.PATH, HOME: process.env.HOME, NODE_ENV: 'production',
                SECRET_TOKEN: 'x'.repeat(32), DB_URI: 'mongodb://127.0.0.1:1/x', GOOGLE_CLIENT_ID: 'x',
                SENTRY_DSN: `http://key@127.0.0.1:${port}/1`,
            },
        });
        child.on('exit', (code) => resolve({ code, at: Date.now() }));
    });

    for (const [name, code, script] of [
        ['an uncaught exception', 10, THROW],
        ['an unhandled rejection', 11, "setTimeout(() => { Promise.reject(new Error('last report')); }, 10);"],
    ]) {
        it(`sends the report for ${name} before it exits`, async () => {
            const receiver = await startReceiver(true);
            const { code: exitCode } = await runApp(receiver.port, script);
            receiver.stop();
            expect(exitCode).to.equal(code);
            expect(sentTo(receiver)).to.include('last report');
        });
    }

    it('waits at most 2 seconds', async () => {
        const receiver = await startReceiver(false);
        const exit = await runApp(receiver.port, THROW);
        receiver.stop();
        expect(exit.code).to.equal(10);
        expect(exit.at - receiver.received[0].at).to.be.within(1000, 2500);
    });

    it('keeps credentials out of error and timing reports', async () => {
        const receiver = await startReceiver(true);
        await runApp(receiver.port, `
            require('mongoose').set('bufferCommands', false);
            const res = await fetch('http://127.0.0.1:' + listener.address().port + '/mcp?token=query-secret&code=code-secret', {
                method: 'POST',
                headers: { authorization: 'Bearer header-secret', cookie: 'token=cookie-secret', referer: 'http://app.test/reset?token=page-secret', 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' },
                body: JSON.stringify({ password: 'body-secret' }),
            });
            await res.text();
            ${THROW}`, 'Math.random = () => 0.1; /* inside the sampled share of timing reports */');
        receiver.stop();
        const sent = sentTo(receiver);
        expect(sent).to.include('MCP token check');
        expect(sent).to.include('last report');
        expect(sent).to.include('"type":"transaction"');
        expect(sent).to.include('token=%5Bredacted%5D');
        for (const secret of ['query-secret', 'code-secret', 'header-secret', 'cookie-secret', 'page-secret', 'body-secret']) expect(sent).to.not.include(secret);
    });

    it('gives every report the address of its own request, or none', async () => {
        const receiver = await startReceiver(true);
        await runApp(receiver.port, `
            require('mongoose').set('bufferCommands', false);
            const send = (method, path, body) => fetch('http://127.0.0.1:' + listener.address().port + path, {
                method, headers: { 'content-type': 'application/json', authorization: 'Bearer x' }, body: body && JSON.stringify(body),
            }).then((res) => res.text());
            const routes = [
                () => send('GET', '/health'),
                () => send('POST', '/api/auth/login?n=1', { identifier: 'someone', password: 'password123' }),
                () => send('GET', '/api/auth/verify-email/abc?n=2'),
                () => send('POST', '/mcp?n=3', {}),
                () => send('POST', '/oauth/token?n=4', { client_id: 'abc' }),
                () => send('POST', '/api/auth/reset-password?n=5', { token: 'abc', newPassword: 'password456' }),
            ];
            for (const route of routes) await route();
            await Promise.all([...routes, ...routes].map((route) => route()));
            setTimeout(() => { throw new Error('last report for person@example.com'); }, 10);`);
        receiver.stop();

        const reports = receiver.received.flatMap((r) => r.body.split('\n')).filter((line) => line.includes('"exception"')).map((line) => JSON.parse(line));
        const seen = {};
        for (const { tags, request } of reports.filter((report) => report.tags?.where)) {
            const address = `${request.method} ${new URL(request.url).pathname}${new URL(request.url).search}`;
            (seen[tags.where] ??= []).push(address);
        }
        expect(seen).to.deep.equal({
            'POST /api/auth/login': Array(3).fill('POST /api/auth/login?n=1'),
            'GET /api/auth/verify-email/:token': Array(3).fill('GET /api/auth/verify-email/[redacted]?n=2'),
            'MCP token check': Array(3).fill('POST /mcp?n=3'),
            'OAuth token': Array(3).fill('POST /oauth/token?n=4'),
            'POST /api/auth/reset-password': Array(3).fill('POST /api/auth/reset-password?n=5'),
        });
        const last = reports.find((report) => report.exception.values[0].value.startsWith('last report'));
        expect(last.request?.url).to.equal(undefined);
        expect(last.exception.values[0].value).to.equal('last report for [email]');
    });
});
