const chai = require('chai');
const chaiHttp = require('chai-http');
const { expect } = require('chai');
const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server');
const server = require('./server');
const { drainBackgroundJobs } = require('../helpers/backgroundJobs');
const cache = require('../helpers/cache');
const Balance = require('../models/balance.model');
const Category = require('../models/category.model');
const Snapshot = require('../models/snapshot.model');
const Transaction = require('../models/transaction.model');

chai.use(chaiHttp);

const HEADER = 'Date & Time,Description,Category,Amount,Type';
const CREDS = { name: 'importer', username: 'importer', email: 'importer@example.com', password: 'password123' };

let cookie;
let user;

const signIn = async () => {
    await chai.request(server).post('/api/auth/register').send(CREDS);
    const login = await chai.request(server).post('/api/auth/login')
        .send({ username: CREDS.username, password: CREDS.password });
    cookie = login.headers['set-cookie'];
    user = login.body.data.user.id;
};

const importFiles = async (...files) => {
    const request = chai.request(server).post('/api/transaction/import/csv').set('Cookie', cookie);
    files.forEach((rows, i) => request.attach('files', Buffer.from([HEADER, ...rows].join('\n')), `rows${i}.csv`));
    return request;
};

const expectBalanceToMatchLedger = async (rows) => {
    const saved = await Transaction.find({ user }).lean();
    expect(saved).to.have.length(rows);
    const net = saved.reduce((sum, t) => sum + (t.type === 'income' ? t.amount : -t.amount), 0);
    expect((await Balance.findOne({ user }).lean()).amount).to.equal(net);
};

const coffee = '2026-01-05 10:00:00,Coffee,food,4,expense';
const salary = '2026-01-06 09:00:00,Salary,salary,900,income';

describe('CSV import', () => {
    beforeEach(signIn);

    describe('the Type column', () => {
        const typeOf = async (word) => {
            const res = await importFiles([`2026-01-05 10:00:00,Row,misc,10,${word}`]);
            return { file: res.body.data.files[0], saved: await Transaction.findOne({ user }).lean() };
        };

        for (const word of ['income', 'Credit', 'CR', 'Deposit', 'Pemasukan', 'KREDIT', 'uang masuk']) {
            it(`reads "${word}" as income`, async () => {
                expect((await typeOf(word)).saved.type).to.equal('income');
            });
        }

        for (const word of ['Expense', 'debit', 'DB', 'Withdrawal', 'Pengeluaran', 'debet', 'Uang Keluar', 'expenses', 'Withdraw', 'purchase', '']) {
            it(`reads "${word}" as an expense`, async () => {
                expect((await typeOf(word)).saved.type).to.equal('expense');
            });
        }

        for (const word of ['Transfer', 'constructor', 'payment', 'refund']) {
            it(`reports "${word}" and saves nothing for it`, async () => {
                const { file, saved } = await typeOf(word);
                expect(file).to.include({ success: 0, failed: 1 });
                expect(file.errors).to.deep.equal([`Row 2: unknown type "${word}", use income or expense`]);
                expect(saved).to.equal(null);
                expect(await Category.countDocuments({ user, name: 'misc' })).to.equal(0);
            });
        }
    });

    describe('rows already in the ledger', () => {
        it('adds nothing the second time and says how many it skipped', async () => {
            const first = await importFiles([coffee, salary]);
            expect(first.body.data).to.include({ totalSuccess: 2, totalFailed: 0, totalSkipped: 0 });

            const second = await importFiles([coffee, salary]);

            expect(second.body.data).to.include({ totalSuccess: 0, totalFailed: 0, totalSkipped: 2 });
            expect(second.body.data.files[0]).to.include({ total: 2, success: 0, failed: 0, skipped: 2 });
            await expectBalanceToMatchLedger(2);
        });

        it('keeps two identical purchases in one file, and adds only the missing one later', async () => {
            await importFiles([coffee, coffee]);
            await expectBalanceToMatchLedger(2);

            const res = await importFiles([coffee, coffee, coffee]);

            expect(res.body.data).to.include({ totalSuccess: 1, totalSkipped: 2 });
            await expectBalanceToMatchLedger(3);
        });

        it('counts a row once when two files of one import overlap', async () => {
            const res = await importFiles([coffee, salary], [salary, '2026-01-07 10:00:00,Bus,transport,2,expense']);

            expect(res.body.data).to.include({ totalSuccess: 3, totalSkipped: 1 });
            await expectBalanceToMatchLedger(3);
        });

        it('imports a row that differs in time, amount, type or description', async () => {
            await importFiles([coffee]);
            const res = await importFiles([
                '2026-01-05 10:00:01,Coffee,food,4,expense',
                '2026-01-05 10:00:00,Coffee,food,4.5,expense',
                '2026-01-05 10:00:00,Coffee,food,4,income',
                '2026-01-05 10:00:00,Coffee beans,food,4,expense',
            ]);
            expect(res.body.data).to.include({ totalSuccess: 4, totalSkipped: 0 });
        });

        it('imports the same entry in another currency', async () => {
            await importFiles([coffee]);
            await Transaction.updateMany({ user }, { $set: { currency: 'eur' } });

            expect((await importFiles([coffee])).body.data).to.include({ totalSuccess: 1, totalSkipped: 0 });
        });

        it('creates no category for a skipped row', async () => {
            await importFiles([coffee]);
            await Transaction.updateMany({ user }, { $set: { category: 'cafe' } });
            await Category.deleteOne({ user, name: 'food' });

            const res = await importFiles([coffee]);

            expect(res.body.data.totalSkipped).to.equal(1);
            expect(await Category.countDocuments({ user, name: 'food' })).to.equal(0);
        });

        it('recognises amounts with three decimals and text over several lines', async () => {
            for (const [amount, description] of [[1.234, 'Fuel'], [1234.567, 'Gold'], [3, 'Lunch\r\nwith tea']]) {
                const res = await chai.request(server).post('/api/transaction').set('Cookie', cookie).send({
                    description, amount, type: 'expense', category: 'food', currency: 'usd',
                    time: '2026-01-05 10:00:00', transaction_timezone: 'UTC',
                });
                expect(res).to.have.status(201);
            }

            const exported = await chai.request(server).get('/api/profile/export').set('Cookie', cookie);
            const again = () => chai.request(server).post('/api/transaction/import/csv').set('Cookie', cookie)
                .attach('files', Buffer.from(exported.text), 'export.csv');
            expect((await again()).body.data).to.include({ totalSuccess: 0, totalSkipped: 3 });

            await Transaction.deleteMany({ user });
            await again();
            const amounts = (await Transaction.find({ user }).lean()).map(t => t.amount).sort((a, b) => a - b);
            expect(amounts).to.deep.equal([1.234, 3, 1234.567]);
        });

        it('recognises its own export, including text the export had to quote and part seconds', async () => {
            await importFiles([coffee, '2026-01-05T10:00:00.250Z,-10% voucher,food,3,expense']);

            const exported = await chai.request(server).get('/api/profile/export').set('Cookie', cookie);
            const res = await chai.request(server).post('/api/transaction/import/csv').set('Cookie', cookie)
                .attach('files', Buffer.from(exported.text), 'export.csv');

            expect(res.body.data).to.include({ totalSuccess: 0, totalSkipped: 2 });
        });

        it('reads only the dates the file covers', async () => {
            await importFiles([coffee]);
            const real = Transaction.find;
            const filters = [];
            Transaction.find = function (filter, ...rest) { filters.push(filter); return real.call(this, filter, ...rest); };
            try {
                await importFiles([salary, coffee]);
            } finally {
                Transaction.find = real;
            }
            expect(filters[0].time.$gte.toISOString()).to.equal('2026-01-05T10:00:00.000Z');
            expect(filters[0].time.$lt.toISOString()).to.equal('2026-01-06T09:00:01.000Z');
        });
    });

    describe('an amount that is too large', () => {
        for (const amount of ['9'.repeat(400), '1000000000000001']) {
            it(`is a row error at ${amount.length} digits, with a short message`, async () => {
                const res = await importFiles([`2026-01-05 10:00:00,Row,food,${amount},expense`, coffee]);

                const file = res.body.data.files[0];
                expect(file).to.include({ success: 1, failed: 1 });
                expect(file.errors).to.deep.equal([`Row 2: invalid amount "${amount.slice(0, 40)}"`]);
                await expectBalanceToMatchLedger(1);
            });
        }

        it('imports the largest amount allowed', async () => {
            await importFiles(['2026-01-05 10:00:00,Row,food,1000000000000000,expense']);
            await expectBalanceToMatchLedger(1);
        });

        for (const amount of ['1e999', '1000000000000001']) {
            it(`is refused when an entry is added or edited with ${amount}`, async () => {
                await importFiles([coffee]);
                const { _id } = await Transaction.findOne({ user }).lean();
                const body = `{"description":"Row","amount":${amount},"type":"expense","category":"food","currency":"usd","time":"2026-01-05 10:00:00","transaction_timezone":"UTC"}`;

                const added = await chai.request(server).post('/api/transaction').set('Cookie', cookie).type('json').send(body);
                const edited = await chai.request(server).patch(`/api/transaction/${_id}`).set('Cookie', cookie).type('json').send(`{"amount":${amount}}`);

                expect(added.status).to.be.oneOf([400, 422]);
                expect(edited).to.have.status(400);
                await expectBalanceToMatchLedger(1);
            });
        }
    });

    it('repeats at most 40 characters of a cell in an error', async () => {
        const word = 'x'.repeat(60);
        const res = await importFiles([
            `2026-01-05 10:00:00,Row,food,10,${word}`,
            `2026-01-05 10:00:00,Row,food,${word},expense`,
            `${word},Row,food,10,expense`,
        ]);
        const short = 'x'.repeat(40);
        expect(res.body.data.files[0].errors).to.deep.equal([
            `Row 2: unknown type "${short}", use income or expense`,
            `Row 3: invalid amount "${short}"`,
            `Row 4: invalid time "${short}"`,
        ]);
    });

    it('hides a database error raised while a category is created', async () => {
        const real = Category.findOneAndUpdate;
        Category.findOneAndUpdate = async () => { throw new Error('connect ECONNREFUSED'); };
        let res;
        try {
            res = await importFiles([coffee]);
        } finally {
            Category.findOneAndUpdate = real;
        }
        expect(res.body.data.files[0].errors).to.deep.equal(['Row 2: this row could not be saved, try importing the file again']);
    });

    it('accepts an import again after one that was refused', async () => {
        expect(await importFiles()).to.have.status(400);
        expect(await importFiles([coffee])).to.have.status(200);
    });

    // The second file fails to load, after the first one was saved.
    const failOnSecondFile = async () => {
        const real = Transaction.find;
        let calls = 0;
        Transaction.find = function (...args) {
            calls += 1;
            if (calls === 2) throw new Error('connection lost');
            return real.apply(this, args);
        };
        try {
            return await importFiles([coffee], [salary]);
        } finally {
            Transaction.find = real;
        }
    };

    it('accepts an import again after one that failed', async () => {
        expect(await failOnSecondFile()).to.have.status(500);
        expect((await importFiles([coffee], [salary])).body.data).to.include({ totalSuccess: 1, totalSkipped: 1 });
    });

    it('refreshes the month and the cache after a failure part way', async () => {
        cache.set(user, 'analytics', '', { stale: true });

        expect(await failOnSecondFile()).to.have.status(500);
        await drainBackgroundJobs();

        expect(cache.get(user, 'analytics')).to.equal(null);
        expect((await Snapshot.findOne({ user, yearMonth: '2026-01' }).lean())?.expense).to.equal(4);
        await expectBalanceToMatchLedger(1);
    });

    it('refuses a second import while one is still running', async () => {
        const rows = Array.from({ length: 300 }, (_, i) => `2026-01-05 10:00:00,row ${i},food,10,expense`);

        const results = await Promise.all([importFiles(rows), importFiles(rows)]);

        expect(results.map(r => r.status).sort()).to.deep.equal([200, 409]);
        await expectBalanceToMatchLedger(300);
        expect((await importFiles(rows)).body.data.totalSkipped).to.equal(300);
    });
});

describe('CSV import on a replica set', () => {
    let replicaSet;
    let suiteUri;

    before(async function () {
        this.timeout(60000);
        await drainBackgroundJobs();
        const { host, port, name } = mongoose.connection;
        suiteUri = `mongodb://${host}:${port}/${name}`;
        replicaSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
        await mongoose.disconnect();
        await mongoose.connect(replicaSet.getUri());
        await Transaction.init();
    });

    after(async () => {
        await drainBackgroundJobs();
        await mongoose.disconnect();
        await mongoose.connect(suiteUri);
        await replicaSet.stop();
    });

    beforeEach(signIn);

    const rows = Array.from({ length: 250 }, (_, i) => `2026-01-05 10:00:00,row ${i},food,10,expense`);

    it('moves the balance with every saved batch', async () => {
        const real = Transaction.insertMany;
        const seen = [];
        Transaction.insertMany = async function (...args) {
            const [saved, balance] = await Promise.all([Transaction.countDocuments({ user }), Balance.findOne({ user }).lean()]);
            seen.push([saved, balance.amount]);
            return real.apply(this, args);
        };
        try {
            await importFiles(rows);
        } finally {
            Transaction.insertMany = real;
        }
        expect(seen).to.deep.equal([[0, 0], [100, -1000], [200, -2000]]);
        await expectBalanceToMatchLedger(250);
    });

    it('saves neither the rows nor the balance change of a batch that cannot be written', async () => {
        const real = Transaction.insertMany;
        let calls = 0;
        Transaction.insertMany = async function (...args) {
            const res = await real.apply(this, args);
            calls += 1;
            if (calls === 2) throw new Error('connection lost');
            return res;
        };
        let res;
        try {
            res = await importFiles(rows);
        } finally {
            Transaction.insertMany = real;
        }
        expect(res.body.data).to.include({ totalSuccess: 150, totalFailed: 100 });
        expect(res.body.data.files[0].errors[0]).to.equal('Row 102: this row could not be saved, try importing the file again');
        await expectBalanceToMatchLedger(150);
    });

    it('stays correct while other entries are saved', async () => {
        const add = () => chai.request(server).post('/api/transaction').set('Cookie', cookie).send({
            description: 'Entry', amount: 7, type: 'income', category: 'gift', currency: 'usd',
            time: '2026-02-01 10:00:00', transaction_timezone: 'UTC',
        });

        const [imported, ...added] = await Promise.all([importFiles(rows), ...Array.from({ length: 8 }, add)]);

        expect(imported.body.data).to.include({ totalSuccess: 250, totalFailed: 0 });
        expect(added.map(r => r.status)).to.deep.equal(Array(8).fill(201));
        await expectBalanceToMatchLedger(258);
    });

    it('reports a row the database refuses and saves the rest of its batch', async () => {
        await Transaction.collection.createIndex(
            { description: 1 },
            { name: 'test_dup_row', unique: true, partialFilterExpression: { description: 'dup row' } }
        );
        try {
            const mixed = [...rows];
            mixed[41] = mixed[43] = mixed[160] = '2026-01-05 10:00:01,dup row,food,10,expense';
            mixed[42] = '2026-01-05 10:00:00,,food,10,expense';

            const res = await importFiles(mixed);

            const file = res.body.data.files[0];
            expect(file).to.include({ success: 247, failed: 3, skipped: 0 });
            expect(file.errors[0]).to.equal('Row 44: description is empty');
            expect(file.errors.slice(1)).to.deep.equal([45, 162].map(n => `Row ${n}: this row could not be saved, try importing the file again`));
            await expectBalanceToMatchLedger(247);
        } finally {
            await Transaction.collection.dropIndex('test_dup_row');
        }
    });
});
