const chai = require('chai');
const chaiHttp = require('chai-http');
const { expect } = require('chai');
const moment = require('moment-timezone');
const server = require('./server');

const Transaction = require('../models/transaction.model');

chai.use(chaiHttp);

const TZ = 'Asia/Jakarta';
const CREDS = {
    name: 'Round Trip',
    username: 'roundtrip',
    email: 'roundtrip@example.com',
    password: 'password123',
};

describe('CSV export and import round trip', () => {
    let cookie;

    beforeEach(async () => {
        await chai.request(server).post('/api/auth/register').send(CREDS);
        const login = await chai.request(server).post('/api/auth/login')
            .send({ identifier: CREDS.email, password: CREDS.password });
        cookie = login.headers['set-cookie'];
    });

    const addTransaction = (over = {}) => chai.request(server)
        .post('/api/transaction').set('Cookie', cookie).send({
            description: 'Coffee', amount: 12, category: 'food', type: 'expense',
            time: moment().tz(TZ).format('YYYY-MM-DD HH:mm:ss'),
            currency: 'usd', transaction_timezone: TZ,
            ...over,
        });

    const exportCsv = () => chai.request(server).get('/api/profile/export').set('Cookie', cookie);

    const importCsv = (text, name = 'upload.csv') => chai.request(server)
        .post('/api/transaction/import/csv').set('Cookie', cookie)
        .attach('files', Buffer.from(text), name);

    it('re-imports its own export without losing a row', async () => {
        await addTransaction();
        const exported = await exportCsv();
        const original = await Transaction.findOne({}).lean();
        await Transaction.deleteMany({});

        const res = await importCsv(exported.text, 'finan-export.csv');

        expect(res).to.have.status(200);
        expect(res.body.data.totalFailed).to.equal(0);
        expect(res.body.data.totalSuccess).to.equal(1);

        const restored = await Transaction.findOne({}).lean();
        expect(restored.description).to.equal(original.description);
        expect(restored.amount).to.equal(original.amount);
        expect(restored.category).to.equal(original.category);
        expect(restored.type).to.equal(original.type);
        expect(restored.transaction_timezone).to.equal(original.transaction_timezone);
        expect(moment(restored.time).toISOString()).to.equal(moment(original.time).toISOString());
    });

    it('re-imports a fractional amount at its original value', async () => {
        await addTransaction({ amount: 25.5 });
        const exported = await exportCsv();
        await Transaction.deleteMany({});

        const res = await importCsv(exported.text, 'finan-export.csv');

        expect(res.body.data.totalSuccess).to.equal(1);
        const restored = await Transaction.findOne({}).lean();
        expect(restored.amount).to.equal(25.5);
    });

    it('counts only data rows, not the export title block', async () => {
        await addTransaction();
        const exported = await exportCsv();
        await Transaction.deleteMany({});

        const res = await importCsv(exported.text);

        expect(res.body.data.files[0].total).to.equal(1);
    });

    it('keeps the currency the row states rather than stamping one code on every import', async () => {
        await addTransaction();
        const exported = await exportCsv();
        await Transaction.deleteMany({});

        await importCsv(exported.text);

        const restored = await Transaction.findOne({}).lean();
        expect(restored.currency).to.equal('usd');
    });

    it('falls back to the user preference when a row states no currency', async () => {
        await chai.request(server).patch('/api/profile/preferences')
            .set('Cookie', cookie).send({ currency: 'EUR' });

        const res = await importCsv(
            'Description,Amount,Type,Category,Date & Time,Timezone\n'
            + `Tea,5,expense,drink,12/8/2026 10:00:00,${TZ}\n`,
        );

        expect(res.body.data.totalSuccess).to.equal(1);
        const row = await Transaction.findOne({}).lean();
        expect(row.currency).to.equal('eur');
    });

    it('still imports a plain CSV that has no title block', async () => {
        const res = await importCsv(
            'Description,Amount,Type,Category,Timestamp,Timezone\n'
            + `Bread,3,expense,food,12/8/2026 09:00:00,${TZ}\n`,
        );

        expect(res.body.data.totalSuccess).to.equal(1);
        expect(res.body.data.totalFailed).to.equal(0);
    });
});
