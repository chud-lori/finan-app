// The import writes rows in chunks, so results must still read as if every row were saved in file order.
const chai = require('chai');
const chaiHttp = require('chai-http');
const { expect } = require('chai');
const server = require('./server');
const Balance = require('../models/balance.model');
const Category = require('../models/category.model');
const Transaction = require('../models/transaction.model');
const User = require('../models/user.model');

chai.use(chaiHttp);

const HEADER = 'Date & Time,Description,Category,Amount,Type';
const goodRow = (i, category = 'food') => `2026-01-05 10:00:00,row ${i},${category},10,expense`;

describe('CSV import batched writes', () => {
    let authCookie;
    let userId;

    beforeEach(async () => {
        const creds = {
            name: 'Import Batch', username: 'importbatch',
            email: 'importbatch@example.com', password: 'password123',
        };
        await chai.request(server).post('/api/auth/register').send(creds);
        const login = await chai.request(server).post('/api/auth/login')
            .send({ username: creds.username, password: creds.password });
        authCookie = login.headers['set-cookie'];
        userId = (await User.findOne({ email: creds.email }))._id;
    });

    const importRows = (rows) => chai.request(server)
        .post('/api/transaction/import/csv')
        .set('Cookie', authCookie)
        .attach('files', Buffer.from([HEADER, ...rows].join('\n'), 'utf8'), 'rows.csv');

    it('writes 201 rows in chunks of 100, 100 and 1', async () => {
        const real = Transaction.insertMany;
        const sizes = [];
        Transaction.insertMany = function (docs, ...rest) {
            sizes.push(docs.length);
            return real.call(this, docs, ...rest);
        };

        let res;
        try {
            res = await importRows(Array.from({ length: 201 }, (_, i) => goodRow(i)));
        } finally {
            Transaction.insertMany = real;
        }

        expect(res).to.have.status(200);
        expect(sizes).to.deep.equal([100, 100, 1]);
    });

    it('imports every row across chunk boundaries with one balance change', async () => {
        const res = await importRows(Array.from({ length: 201 }, (_, i) => goodRow(i)));

        expect(res).to.have.status(200);
        expect(res.body.data).to.include({ totalSuccess: 201, totalFailed: 0 });
        const saved = await Transaction.find({ user: userId }).sort({ description: 1 }).lean();
        expect(saved).to.have.length(201);
        expect(saved[0]).to.include({ currency: 'idr', type: 'expense', project: null, __v: 0 });
        expect(saved[0].createdAt).to.be.an.instanceOf(Date);
        expect((await Balance.findOne({ user: userId })).amount).to.equal(-2010);
    });

    it('resolves each category once even when its rows span several chunks', async () => {
        const CATEGORIES = ['food', 'transport', 'utility'];
        const real = Category.findOneAndUpdate;
        let upserts = 0;
        Category.findOneAndUpdate = function (...args) {
            upserts += 1;
            return real.apply(this, args);
        };

        let res;
        try {
            res = await importRows(Array.from({ length: 250 }, (_, i) => goodRow(i, CATEGORIES[i % 3])));
        } finally {
            Category.findOneAndUpdate = real;
        }

        expect(res).to.have.status(200);
        expect(res.body.data.totalSuccess).to.equal(250);
        expect(upserts).to.equal(CATEGORIES.length);
        expect(await Category.countDocuments({ user: userId, name: { $in: CATEGORIES } })).to.equal(3);
    });

    describe('with rows that fail', () => {
        beforeEach(async () => {
            await Transaction.collection.createIndex(
                { description: 1 },
                { name: 'test_dup_row', unique: true, partialFilterExpression: { description: 'dup row' } }
            );
            await Transaction.collection.insertOne({ description: 'dup row' });
        });
        afterEach(async () => { await Transaction.collection.dropIndex('test_dup_row'); });

        it('reports bad rows mid-chunk and in a later chunk in row order', async () => {
            const rows = Array.from({ length: 250 }, (_, i) => goodRow(i));
            rows[10] = '2026-01-05 10:00:00,,food,10,expense';
            rows[40] = `2026-01-05 10:00:00,${'x'.repeat(501)},food,10,expense`;
            rows[41] = '2026-01-05 10:00:00,dup row,food,10,expense';
            rows[150] = '2026-01-05 10:00:00,row 150,food,abc,expense';
            rows[160] = '2026-01-05 10:00:00,dup row,food,10,expense';
            rows[230] = 'not a date,row 230,food,10,expense';

            const res = await importRows(rows);

            expect(res).to.have.status(200);
            const file = res.body.data.files[0];
            expect(file).to.include({ total: 250, success: 244, failed: 6 });
            expect(file.errors).to.have.length(6);
            expect(file.errors[0]).to.equal('Row 12: description is empty');
            expect(file.errors[1]).to.match(/^Row 42: Transaction validation failed: description: /);
            expect(file.errors[2]).to.equal('Row 43: this row could not be saved, try importing the file again');
            expect(file.errors[3]).to.equal('Row 152: invalid amount "abc"');
            expect(file.errors[4]).to.equal('Row 162: this row could not be saved, try importing the file again');
            expect(file.errors[5]).to.equal('Row 232: invalid time "not a date"');

            expect(await Transaction.countDocuments({ user: userId })).to.equal(244);
            expect((await Balance.findOne({ user: userId })).amount).to.equal(-2440);
        });
    });
});
