const chai = require('chai');
const chaiHttp = require('chai-http');
const { expect } = require('chai');
const server = require('./server');

const Transaction = require('../models/transaction.model');

chai.use(chaiHttp);

const TZ = 'Asia/Jakarta';
const CREDS = {
    name: 'Amount Parse',
    username: 'amountparse',
    email: 'amountparse@example.com',
    password: 'password123',
};

describe('CSV import amount parsing', () => {
    let cookie;

    beforeEach(async () => {
        await chai.request(server).post('/api/auth/register').send(CREDS);
        const login = await chai.request(server).post('/api/auth/login')
            .send({ identifier: CREDS.email, password: CREDS.password });
        cookie = login.headers['set-cookie'];
    });

    const importAmount = (written) => chai.request(server)
        .post('/api/transaction/import/csv').set('Cookie', cookie)
        .attach('files', Buffer.from(
            'Description,Amount,Type,Category,Date & Time,Timezone\n'
            + `Item,"${written}",expense,food,12/8/2026 10:00:00,${TZ}\n`,
        ), 'upload.csv');

    const imported = async (written) => {
        const res = await importAmount(written);
        expect(res.body.data.totalSuccess, `"${written}" was rejected`).to.equal(1);
        const row = await Transaction.findOne({}).lean();
        return row.amount;
    };

    describe('a decimal separator is a decimal separator', () => {
        it('reads two decimal places as a fraction, not as hundreds', async () => {
            expect(await imported('25.50')).to.equal(25.5);
        });

        it('reads a value below one as a fraction', async () => {
            expect(await imported('0.99')).to.equal(0.99);
        });

        it('reads a thousands comma beside a decimal point', async () => {
            expect(await imported('1,234.56')).to.equal(1234.56);
        });

        it('reads the comma form used where the comma is the decimal mark', async () => {
            expect(await imported('1.234,56')).to.equal(1234.56);
        });

        it('reads a bare comma decimal', async () => {
            expect(await imported('1,50')).to.equal(1.5);
        });
    });

    describe('a thousands separator is still a thousands separator', () => {
        it('keeps repeated dot groups as one whole number', async () => {
            expect(await imported('1.234.567')).to.equal(1234567);
        });

        it('keeps a single comma group as one whole number', async () => {
            expect(await imported('1,500')).to.equal(1500);
        });

        it('strips a currency prefix and spaces', async () => {
            expect(await imported('Rp 1.500')).to.equal(1500);
        });

        it('leaves a plain integer alone', async () => {
            expect(await imported('25')).to.equal(25);
        });
    });

    describe('the one genuinely ambiguous form keeps its existing reading', () => {
        it('treats a single dot before exactly three digits as thousands', async () => {
            expect(await imported('1.234')).to.equal(1234);
        });
    });

    describe('an unreadable amount is still rejected', () => {
        it('rejects text', async () => {
            const res = await importAmount('abc');
            expect(res.body.data.totalFailed).to.equal(1);
            expect(res.body.data.totalSuccess).to.equal(0);
        });

        it('rejects zero', async () => {
            const res = await importAmount('0');
            expect(res.body.data.totalFailed).to.equal(1);
        });

        it('rejects a negative value', async () => {
            const res = await importAmount('-5');
            expect(res.body.data.totalFailed).to.equal(1);
        });
    });
});
