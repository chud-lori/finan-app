const chai = require('chai');
const chaiHttp = require('chai-http');
const { expect } = require('chai');
const bcrypt = require('bcrypt');
const { spawnSync } = require('child_process');
const server = require('./server');
const limiter = require('../middleware/rateLimit');
const { parseScope } = require('../helpers/oauth');
const Balance = require('../models/balance.model');
const Category = require('../models/category.model');
const OAuthClient = require('../models/oauthClient.model');
const PasswordReset = require('../models/passwordReset.model');
const Transaction = require('../models/transaction.model');
const User = require('../models/user.model');

chai.use(chaiHttp);

const CREDS = { name: 'Limits', username: 'limits', email: 'limits@example.com', password: 'password123' };
const HEADER = 'Date & Time,Description,Category,Amount,Type';

const post = (url, body) => chai.request(server).post(url).send(body);

const signIn = async () => {
    await post('/api/auth/register', CREDS);
    const login = await post('/api/auth/login', { identifier: CREDS.email, password: CREDS.password });
    return { cookie: login.headers['set-cookie'], user: login.body.data.user.id };
};

describe('Account field lengths', () => {
    const longEmail = `${'a'.repeat(60)}@${'b'.repeat(62)}.${'c'.repeat(62)}.${'d'.repeat(62)}.example.com`;

    let keys;
    const { check, peek } = limiter;
    beforeEach(() => {
        keys = [];
        limiter.check = (key) => { keys.push(key); return true; };
        limiter.peek = (key) => { keys.push(key); return true; };
    });
    afterEach(() => Object.assign(limiter, { check, peek }));

    for (const [url, body] of [
        ['/api/auth/login', { identifier: longEmail, password: 'password123' }],
        ['/api/auth/login', { username: 'u'.repeat(255), password: 'password123' }],
        ['/api/auth/forgot-password', { email: longEmail }],
        ['/api/auth/resend-verification', { email: longEmail }],
    ]) {
        it(`refuses ${Object.keys(body)[0]} over 254 characters on ${url} before counting the attempt`, async () => {
            expect(await post(url, body)).to.have.status(400);
            expect(keys).to.deep.equal([]);
        });
    }

    it('still counts an attempt of ordinary length', async () => {
        await post('/api/auth/login', { identifier: 'nobody@example.com', password: 'password123' });
        expect(keys).to.include('login:nobody@example.com');
    });

    it('refuses to register an email or username that could not be used later', async () => {
        const email = await post('/api/auth/register', { ...CREDS, email: longEmail });
        const username = await post('/api/auth/register', { ...CREDS, username: 'u'.repeat(101) });
        expect(email.status).to.be.oneOf([400, 422]);
        expect(username).to.have.status(400);
        expect(await User.countDocuments()).to.equal(0);
    });
});

describe('Maximum password length', () => {
    // 37 characters, 74 bytes.
    const tooLong = 'é'.repeat(37);
    const message = 'Password is too long. The limit is 72 characters, and accented letters or emoji count as more than one.';

    it('is stated when registering, changing and resetting', async () => {
        const registered = await post('/api/auth/register', { ...CREDS, password: tooLong });
        expect(registered).to.have.status(400);
        expect(registered.body.message).to.equal(message);

        const { cookie, user } = await signIn();
        const changed = await chai.request(server).patch('/api/auth/password').set('Cookie', cookie)
            .send({ currentPassword: CREDS.password, newPassword: tooLong });
        expect(changed).to.have.status(400);
        expect(changed.body.message).to.equal(message);

        const tokenHash = require('crypto').createHash('sha256').update('reset-me').digest('hex');
        await PasswordReset.create({ user, tokenHash, expiresAt: new Date(Date.now() + 60_000) });
        const reset = await post('/api/auth/reset-password', { token: 'reset-me', newPassword: tooLong });
        expect(reset).to.have.status(400);
        expect(reset.body.message).to.equal(message);
        expect(await post('/api/auth/reset-password', { token: 'reset-me', newPassword: 'x'.repeat(72) })).to.have.status(200);
    });

    it('does not lock out or trap an account that already has a longer one', async () => {
        const old = 'long-password-'.repeat(8);
        await User.create({ ...CREDS, password: await bcrypt.hash(old, 4) });
        const login = await post('/api/auth/login', { identifier: CREDS.email, password: old });
        expect(login).to.have.status(200);

        const changed = await chai.request(server).patch('/api/auth/password').set('Cookie', login.headers['set-cookie'])
            .send({ currentPassword: old, newPassword: 'a-new-password' });
        expect(changed).to.have.status(200);
    });
});

describe('API responses', () => {
    it('are marked as not to be stored, signed in or not', async () => {
        const { cookie } = await signIn();
        const profile = await chai.request(server).get('/api/profile').set('Cookie', cookie);
        const refused = await chai.request(server).get('/api/profile');
        expect(profile).to.have.header('cache-control', 'no-store');
        expect(refused).to.have.header('cache-control', 'no-store');
    });
});

describe('Signing secret length', () => {
    const load = (secret) => spawnSync(process.execPath, ['-e', "require('./config/keys')"], {
        cwd: `${__dirname}/..`,
        env: { ...process.env, NODE_ENV: 'production', SECRET_TOKEN: secret, DB_URI: 'mongodb://127.0.0.1/x', GOOGLE_CLIENT_ID: 'x' },
        encoding: 'utf8',
    });

    it('warns about a short one, keeps starting, and never prints it', () => {
        const { status, stdout, stderr } = load('short-value');
        expect(status).to.equal(0);
        expect(stderr).to.contain('SECRET_TOKEN is shorter than 32 characters');
        expect(stdout + stderr).to.not.contain('short-value');
    });

    it('says nothing about a long one', () => {
        expect(load('x'.repeat(32)).stderr).to.not.contain('SECRET_TOKEN');
    });
});

describe('Connector app registration', () => {
    const DAY = 24 * 60 * 60 * 1000;
    const uri = (length) => 'https://app.example.com/'.padEnd(length, 'a');
    const registerApp = (redirectUris) => post('/oauth/register', { redirect_uris: redirectUris, token_endpoint_auth_method: 'none' });

    it('accepts 10 redirect addresses of 2,000 characters and nothing beyond', async () => {
        expect(await registerApp(Array(10).fill(uri(2000)))).to.have.status(201);
        for (const uris of [Array(11).fill(uri(30)), [uri(2001)]]) {
            const res = await registerApp(uris);
            expect(res).to.have.status(400);
            expect(res.body.error).to.equal('invalid_redirect_uri');
        }
        expect(await OAuthClient.countDocuments()).to.equal(1);
    });

    it('keeps each known scope once', () => {
        expect(parseScope('finan:read constructor finan:read toString')).to.deep.equal(['finan:read']);
    });

    it('sets a new app to be removed after 30 days, by the database', async () => {
        await registerApp([uri(30)]);
        const client = await OAuthClient.findOne().lean();
        expect(client.expiresAt.getTime()).to.be.closeTo(Date.now() + 30 * DAY, 60_000);

        await OAuthClient.init();
        const ttl = (await OAuthClient.collection.indexes()).find(index => index.key.expiresAt);
        expect(ttl.expireAfterSeconds).to.equal(0);
    });
});

describe('Text on edit and import', () => {
    let cookie, user;
    beforeEach(async () => { ({ cookie, user } = await signIn()); });

    const importRows = (...rows) => chai.request(server).post('/api/transaction/import/csv').set('Cookie', cookie)
        .attach('files', Buffer.from([HEADER, ...rows].join('\n')), 'rows.csv');
    const patch = (id, body) => chai.request(server).patch(`/api/transaction/${id}`).set('Cookie', cookie).send(body);

    it('is cleaned on edit, and refused when nothing is left', async () => {
        await importRows('2026-01-05 10:00:00,Coffee,food,4,expense');
        const { _id } = await Transaction.findOne({ user });

        expect(await patch(_id, { description: '<b>Tea</b>', category: '<i>Food</i>' })).to.have.status(200);
        expect(await Transaction.findById(_id).lean()).to.include({ description: 'Tea', category: 'food' });

        expect(await patch(_id, { description: '<b></b>' })).to.have.status(400);
        expect(await patch(_id, { category: '<b></b>' })).to.have.status(400);
        expect(await patch(_id, { description: 'a < b' })).to.have.status(200);
        expect((await Transaction.findById(_id).lean()).description).to.equal('a < b');
    });

    it('is cleaned on import, and a row with nothing left is an error', async () => {
        const res = await importRows(
            '2026-01-05 10:00:00,<b>Coffee</b>,<i>Food</i>,4,expense',
            '2026-01-05 10:00:00,<b></b>,food,4,expense',
            '2026-01-05 10:00:00,Coffee,<b></b>,4,expense',
        );
        expect(res.body.data.files[0].errors).to.deep.equal(['Row 3: description is empty', 'Row 4: category is empty']);
        expect(await Transaction.findOne({ user }).lean()).to.include({ description: 'Coffee', category: 'food' });
        expect(await Category.countDocuments({ user, name: 'food' })).to.equal(1);
    });

    it('recognises a row that was saved before the text was cleaned', async () => {
        await Transaction.create({
            user, description: '<b>Coffee</b>', category: 'food', amount: 4, type: 'expense', currency: 'idr',
            time: new Date('2026-01-05T10:00:00Z'), transaction_timezone: 'UTC',
        });
        const res = await importRows('2026-01-05 10:00:00,<b>Coffee</b>,food,4,expense');
        expect(res.body.data).to.include({ totalSuccess: 0, totalSkipped: 1 });
    });
});

describe('Category names that contain a tag', () => {
    let cookie, user;
    beforeEach(async () => { ({ cookie, user } = await signIn()); });

    it('are cleaned on rename, and refused when nothing is left', async () => {
        const { _id } = await Category.create({ user, name: 'gifts', type: 'expense' });
        const rename = (name) => chai.request(server).patch(`/api/category/${_id}/rename`).set('Cookie', cookie).send({ name });

        const res = await rename('<b>Presents</b>');
        expect(res).to.have.status(200);
        expect(res.body.data.name).to.equal('presents');
        expect(await rename('<b></b>')).to.have.status(400);
        expect((await Category.findById(_id)).name).to.equal('presents');
    });

    for (const name of ['gifts <family>', '<family>']) {
        it(`still work on edit and import when "${name}" is already stored`, async () => {
            await Category.create({ user, name, type: 'expense' });
            const entry = await Transaction.create({
                user, description: 'Toy', category: name, amount: 4, type: 'expense', currency: 'idr',
                time: new Date('2026-01-05T10:00:00Z'), transaction_timezone: 'UTC',
            });
            const before = await Category.countDocuments({ user });

            const edited = await chai.request(server).patch(`/api/transaction/${entry._id}`).set('Cookie', cookie)
                .send({ description: 'Ball', category: name });
            expect(edited).to.have.status(200);
            expect(await Transaction.findById(entry._id).lean()).to.include({ description: 'Ball', category: name });

            const imported = await chai.request(server).post('/api/transaction/import/csv').set('Cookie', cookie)
                .attach('files', Buffer.from(`${HEADER}\n2026-02-05 10:00:00,Book,${name},4,expense`), 'rows.csv');
            expect(imported.body.data).to.include({ totalSuccess: 1, totalFailed: 0 });
            expect((await Transaction.findOne({ user, description: 'Book' }).lean()).category).to.equal(name);
            expect(await Category.countDocuments({ user })).to.equal(before);
        });
    }
});

describe('CSV import limits', () => {
    let cookie, user;
    beforeEach(async () => { ({ cookie, user } = await signIn()); });

    const importFiles = (files) => {
        const request = chai.request(server).post('/api/transaction/import/csv').set('Cookie', cookie);
        for (const [name, text] of Object.entries(files)) request.attach('files', Buffer.from(text), name);
        return request;
    };
    const expectNothingSaved = async () => {
        expect(await Transaction.countDocuments({ user })).to.equal(0);
        expect((await Balance.findOne({ user })).amount).to.equal(0);
    };
    const rowTooLong = (name) => `"${name}" has a row over 64 KB, which is too long to read. A missing closing quote can cause this. Nothing was imported.`;
    const good = `${HEADER}\n2026-01-05 10:00:00,Coffee,food,4,expense`;

    for (const [name, lineEnd] of [['LF', '\n'], ['CRLF', '\r\n'], ['CR', '\r']]) {
        it(`refuses the whole upload when one file has over 20,000 rows (${name})`, async () => {
            const res = await importFiles({ 'good.csv': good, 'big.csv': HEADER + `${lineEnd}a`.repeat(20_001) });
            expect(res).to.have.status(400);
            expect(res.body.message).to.equal('"big.csv" has more than 20,000 rows. Split it into smaller files. Nothing was imported.');
            await expectNothingSaved();
        });
    }

    it('reads a file of exactly 20,000 rows', async () => {
        const res = await importFiles({ 'full.csv': HEADER + '\na'.repeat(20_000) });
        expect(res).to.have.status(200);
        expect(res.body.data.files[0].total).to.equal(20_000);
    });

    it('leaves blank lines and rows of separators out of the limit and the results', async () => {
        const res = await importFiles({
            'spaced.csv': `${good}\n${'\n'.repeat(15_000)}${',,,,\n'.repeat(15_000)}2026-01-06 10:00:00,Tea,food,x,expense\n`,
        });
        expect(res).to.have.status(200);
        expect(res.body.data.files[0]).to.include({ total: 2, success: 1, failed: 1 });
        expect(res.body.data.files[0].errors).to.deep.equal(['Row 30003: invalid amount "x"']);
    });

    it('describes one very long cell truthfully', async () => {
        const res = await importFiles({ 'long.csv': `${HEADER}\n2026-01-05 10:00:00,${'x'.repeat(70_000)},food,4,expense` });
        expect(res).to.have.status(400);
        expect(res.body.message).to.equal(rowTooLong('long.csv'));
        await expectNothingSaved();
    });

    it('refuses a row that never ends, and says where to look', async () => {
        const res = await importFiles({ 'open.csv': `${HEADER}\n2026-01-05 10:00:00,"Coffee,food,4,expense${'\na,b'.repeat(30_000)}` });
        expect(res).to.have.status(400);
        expect(res.body.message).to.equal(rowTooLong('open.csv'));
        await expectNothingSaved();
    });

    it('refuses an upload over 15 MB in total', async () => {
        // fetch, because superagent never reads a reply that arrives before it has sent everything.
        const form = new FormData();
        for (const name of ['a.csv', 'b.csv', 'c.csv', 'd.csv']) {
            form.append('files', new Blob([good + ' '.repeat(4 * 1024 * 1024)], { type: 'text/csv' }), name);
        }
        const res = await fetch(`http://127.0.0.1:${server.httpServer.address().port}/api/transaction/import/csv`, {
            method: 'POST', headers: { Cookie: cookie[0].split(';')[0] }, body: form,
        });
        expect(res.status).to.equal(413);
        expect((await res.json()).message).to.equal('These files are over 15 MB together. Import fewer at a time.');
        await expectNothingSaved();
    });

    it('says so when one file is over 5 MB', async () => {
        const res = await importFiles({ 'a.csv': good + ' '.repeat(5 * 1024 * 1024) });
        expect(res).to.have.status(400);
        expect(res.body.message).to.equal('File too large. The limit is 5 MB per file.');
    });

    it('reads quoted text correctly throughout a large file', async () => {
        const text = (i) => `He said ""${'x'.repeat(i % 97)}"", then left\nline ${i}`;
        const rows = Array.from({ length: 3000 }, (_, i) => `2026-01-05 10:00:00,"${text(i)}",food,${i + 1},expense`);
        const res = await importFiles({ 'quotes.csv': [HEADER, ...rows].join('\n') });
        expect(res.body.data).to.include({ totalSuccess: 3000, totalFailed: 0 });
        const saved = await Transaction.find({ user }).sort({ amount: 1 }).lean();
        saved.forEach((entry, i) => expect(entry.description).to.equal(text(i).replace(/""/g, '"')));
    });
});
