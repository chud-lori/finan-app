const chai = require('chai');
const chaiHttp = require('chai-http');
const { expect } = require('chai');
const server = require('./server');
const Balance = require('../models/balance.model');
const Category = require('../models/category.model');
const Transaction = require('../models/transaction.model');

chai.use(chaiHttp);

const CREDS = { name: 'picker', username: 'picker', email: 'picker@example.com', password: 'password123' };
const ANSWERS = { expenseCategory: 'food', incomeCategory: 'salary' };

let cookie;
let user;

const send = (path, files, field, columns, timezone = 'UTC') => {
    const request = chai.request(server).post(`/api/transaction/import/csv${path}`).set('Cookie', cookie).field('userTimezone', timezone);
    if (columns !== undefined) request.field('columns', JSON.stringify(columns));
    files.forEach((text, i) => request.attach(field, Buffer.from(text), `file${i}.csv`));
    return request;
};
const preview = async (text, columns) => (await send('/preview', [text], 'file', columns)).body.data;
const importFile = (text, columns) => send('', [text], 'files', [columns]);
const ledger = () => Transaction.find({ user }).sort({ _id: 1 }).lean();

// Made-up files. `picks` is what the user still has to choose, `rows` is day, description, signed amount.
const SAMPLES = {
    'one signed amount': {
        text: 'Posting Date,Details,Amount,Balance\n01/25/2026,Coffee,-4.50,95.50\n01/26/2026,Pay,"1,200.00","1,295.50"',
        asks: ['minus'], picks: { minus: 'expense' },
        rows: [['2026-01-25', 'Coffee', -4.5], ['2026-01-26', 'Pay', 1200]],
    },
    'a card, where a payment is the negative one': {
        text: 'Date,Merchant,Amount\n2026-01-25,Coffee,4.50\n2026-01-26,Card payment,-100.00',
        asks: ['minus'], picks: { minus: 'income' },
        rows: [['2026-01-25', 'Coffee', -4.5], ['2026-01-26', 'Card payment', 100]],
    },
    'separate columns, semicolons, a title block and comma decimals': {
        text: 'Mutasi Rekening;;;;\r\nPeriode;01/01/2026 - 31/01/2026;;;\r\n\r\nTanggal;Keterangan;Debet;Kredit;Saldo\r\n25/01/2026;Kopi;4,50;;1.095,50\r\n26/01/2026;Gaji;;1.200,00;2.295,50\r\n27/01/2026;Sewa;1.000,00;0,00;1.295,50\r\n',
        asks: [], picks: {},
        rows: [['2026-01-25', 'Kopi', -4.5], ['2026-01-26', 'Gaji', 1200], ['2026-01-27', 'Sewa', -1000]],
    },
    'money out written with a minus in its own column': {
        text: 'Date\tDescription\tMoney out\tMoney in\n2026-01-25\tCoffee\t-4.50\t\n2026-01-26\tPay\t\t1200.00',
        asks: [], picks: {},
        rows: [['2026-01-25', 'Coffee', -4.5], ['2026-01-26', 'Pay', 1200]],
    },
    'an unnamed column that says which': {
        text: "Account,'123\n\nTanggal,Uraian,Cabang,Jumlah,,Saldo\n'25/01/2026,Kopi,0001,4.50,DB,95.50\n'26/01/2026,Gaji,0001,\"1,200.00\",CR,\"1,295.50\"",
        asks: [], picks: {},
        rows: [['2026-01-25', 'Kopi', -4.5], ['2026-01-26', 'Gaji', 1200]],
    },
    'letters after the amount, and none on some rows': {
        text: 'Date,Description,Amount\n25 Jan 2026,Coffee,USD 4.50\n26 Des 2026,Payment,"1,200.00 CR"',
        asks: ['blank'], picks: { blank: 'expense' },
        rows: [['2026-01-25', 'Coffee', -4.5], ['2026-12-26', 'Payment', 1200]],
    },
    'dates that can be read two ways': {
        text: 'Date,Description,Debit,Credit\n05/12/2026,Coffee,4.50,\n06/12/2026,Pay,,1200.00',
        asks: ['dateOrder'], picks: { dateOrder: 'dmy' },
        rows: [['2026-12-05', 'Coffee', -4.5], ['2026-12-06', 'Pay', 1200]],
    },
    'amounts that can be read two ways': {
        text: 'Tanggal,Keterangan,Debit,Kredit\n25/01/2026,Kopi,Rp 4.500,\n26/01/2026,Gaji,,"Rp 120.000,-"',
        asks: ['decimal'], picks: { decimal: ',' },
        rows: [['2026-01-25', 'Kopi', -4500], ['2026-01-26', 'Gaji', 120000]],
    },
    'no header at all': {
        text: '"01/25/2026","-4.50","*","","Coffee shop"\n"01/26/2026","1200.00","*","","Pay for January"',
        asks: ['minus'], picks: { minus: 'expense' },
        rows: [['2026-01-25', 'Coffee shop', -4.5], ['2026-01-26', 'Pay for January', 1200]],
    },
    'untrusted and repeated names': {
        text: '__proto__,constructor,Amount,Amount\n2026-01-25,Coffee,-4.50,9\n2026-01-26,Pay,1200.00,9',
        asks: ['minus'], picks: { date: 0, description: 1, amount: 2, layout: 'sign', minus: 'expense' },
        rows: [['2026-01-25', 'Coffee', -4.5], ['2026-01-26', 'Pay', 1200]],
    },
};

describe('CSV import with picked columns', () => {
    beforeEach(async () => {
        await chai.request(server).post('/api/auth/register').send(CREDS);
        const login = await chai.request(server).post('/api/auth/login').send({ username: CREDS.username, password: CREDS.password });
        cookie = login.headers['set-cookie'];
        user = login.body.data.user.id;
        await chai.request(server).get('/api/transaction/category').set('Cookie', cookie);
    });

    describe('what the preview shows is what the import saves', () => {
        for (const [name, { text, asks, picks, rows }] of Object.entries(SAMPLES)) {
            it(name, async () => {
                const first = await preview(text);
                const start = await preview(text, { ...first.columns, ...picks, minus: null, blank: null, dateOrder: null, decimal: null });
                expect(start.missing.filter((field) => !field.endsWith('Category'))).to.deep.equal(asks);
                expect(await Transaction.countDocuments({ user })).to.equal(0);

                const columns = { ...first.columns, ...picks, ...ANSWERS };
                const shown = await preview(text, columns);
                expect(shown.missing).to.deep.equal([]);
                expect(shown.columns).to.deep.equal(columns);
                const signed = (row) => (row.type === 'income' ? row.amount : -row.amount);
                expect(shown.rows.map((row) => [row.day, row.description, signed(row)])).to.deep.equal(rows);
                expect(shown).to.include({ ready: rows.length, failed: 0 });

                const res = await importFile(text, shown.columns);
                expect(res.body.data).to.include({ totalSuccess: rows.length, totalFailed: 0, totalSkipped: 0 });
                const saved = await ledger();
                const asShown = ({ time, description, amount, type, category, currency }) => ({ day: time.toISOString().slice(0, 10), description, amount, type, category, currency });
                expect(saved.map(asShown)).to.deep.equal(shown.rows.map(({ rowNum: _rowNum, ...row }) => row));
                const net = rows.reduce((sum, [, , amount]) => sum + amount, 0);
                expect((await Balance.findOne({ user }).lean()).amount).to.equal(net);

                expect((await importFile(text, shown.columns)).body.data).to.include({ totalSuccess: 0, totalSkipped: rows.length });
            });
        }
    });

    describe('questions', () => {
        it('shows the example both ways and takes no answer the file already disproves', async () => {
            const [question] = (await preview(SAMPLES['dates that can be read two ways'].text)).questions;
            expect(question).to.deep.equal({ field: 'dateOrder', example: '05/12/2026', options: [{ value: 'dmy', day: '2026-12-05' }, { value: 'mdy', day: '2026-05-12' }] });

            const { columns } = await preview('Date,Description,Debit,Credit\n05/12/2026,Coffee,4.50,\n25/12/2026,Pay,,1200.00');
            const shown = await preview('Date,Description,Debit,Credit\n05/12/2026,Coffee,4.50,\n25/12/2026,Pay,,1200.00', { ...columns, ...ANSWERS, dateOrder: 'mdy' });
            expect(shown.questions).to.deep.equal([]);
            expect(shown.rows.map((row) => row.day)).to.deep.equal(['2026-12-05', '2026-12-25']);
        });

        it('asks about a two-digit year that could come first', async () => {
            const { questions } = await preview('Date,Description,Debit,Credit\n26-01-05,Coffee,4.50,\n26-01-15,Pay,,1200.00');
            expect(questions[0].options.map((option) => option.value)).to.deep.equal(['dmy', 'ymd']);
        });

        it('does not ask when every date reads the same', async () => {
            expect((await preview('Date,Description,Debit,Credit\n05/05/2026,Coffee,4.50,')).questions).to.deep.equal([]);
        });

        it('says what the example becomes for each answer about a plus or minus', async () => {
            const [negative] = (await preview('Date,Description,Amount\n2026-01-25,Pay,1200.00\n2026-01-26,Coffee,-4.50')).questions;
            expect(negative).to.deep.equal({ field: 'minus', example: '-4.50', detail: 'Coffee', sameForAll: false, options: [{ value: 'expense', type: 'expense' }, { value: 'income', type: 'income' }] });
            const [positive] = (await preview('Date,Description,Amount\n2026-01-26,Coffee,4.50')).questions;
            expect(positive.sameForAll).to.equal(true);
            expect(positive.options).to.deep.equal([{ value: 'income', type: 'expense' }, { value: 'expense', type: 'income' }]);
        });

        it('refuses an import that leaves one open, and saves none of its files', async () => {
            const { columns } = await preview(SAMPLES['one signed amount'].text);
            const known = 'Date,Description,Category,Amount,Type\n2026-01-05,Tea,food,3,expense';
            const res = await send('', [known, SAMPLES['one signed amount'].text], 'files', [null, { ...columns, ...ANSWERS }]);
            expect(res).to.have.status(400);
            expect(res.body.message).to.equal('"file1.csv" still needs some choices about its columns. Nothing was imported.');
            expect(await Transaction.countDocuments({ user })).to.equal(0);
        });
    });

    it('guesses the column that says in or out even when a few of its words are unknown', async () => {
        const { columns } = await preview('Date,Description,Amount,Kind\n2026-01-25,Tea,3,DEBIT\n2026-01-26,Pay,9,CREDIT\n2026-01-27,Card,1,FEE');
        expect(columns).to.include({ layout: 'words', amount: 2, type: 3 });
    });

    describe('rows that cannot be read for certain', () => {
        const errorsFor = async (header, row, over = {}) => {
            const text = `${header}\n${row}`;
            const { columns } = await preview(text);
            const picked = { ...columns, ...ANSWERS, ...over };
            const shown = await preview(text, picked);
            const res = await importFile(text, picked);
            expect(res.body.data.files[0].errors).to.deep.equal(shown.errors);
            return shown.errors;
        };
        const two = 'Date,Description,Debit,Credit';
        const cases = [
            [two, '2026-01-25,Coffee,4.50,4.50', 'Row 2: has both money out and money in'],
            [two, '2026-01-25,Opening,,\n2026-01-26,Tea,3,\n2026-01-27,Pay,,9', 'Row 2: amount is empty'],
            [two, '2026-01-25,Tea,3,\n2026-01-26,Tea,4,\n2026-01-27,Refund,-3,\n2026-01-28,Pay,,9', 'Row 4: "-3" has a different sign from the other rows'],
            [two, '2026-01-25,Tea,"3,50",\n2026-01-26,Tea,4.50,\n2026-01-27,Tea,4.50,\n2026-01-28,Pay,,9.50', 'Row 2: invalid amount "3,50"'],
            [two, '31/02/2026,Tea,3,\n25/01/2026,Pay,,9', 'Row 2: invalid date "31/02/2026"'],
            [two, `2026-01-25,${'x'.repeat(501)},3,\n2026-01-25,Pay,,9`, 'Row 2: description must be 500 characters or fewer'],
            ['Date,Description,Amount,Type', '2026-01-25,Tea,3,Transfer\n2026-01-25,Tea,3,DB', 'Row 2: "Transfer" does not say money in or out', { layout: 'words', amount: 2, type: 3 }],
            ['Date,Description,Amount', '2026-01-25,Tea,3 DB', 'Row 2: "3 DB" has letters that say money in or out', { layout: 'sign', minus: 'expense' }],
        ];
        for (const [header, row, error, over] of cases) {
            it(error, async () => { expect(await errorsFor(header, row, over)).to.deep.equal([error]); });
        }

        it('accepts currency text beside an amount, and refuses a K or anything else that could change it', async () => {
            const text = `${two}\n2026-01-25,Tea,C$3.50,\n2026-01-26,Pay,,EUR 9.00\n2026-01-27,Rent,45K,\n2026-01-28,Rent,5 jt,\n2026-01-29,Fee,12%,`;
            const shown = await preview(text, { date: 0, description: 1, layout: 'two', moneyOut: 2, moneyIn: 3, ...ANSWERS });
            expect(shown.rows.map((row) => [row.type, row.amount, row.currency])).to.deep.equal([['expense', 3.5, 'idr'], ['income', 9, 'eur']]);
            expect(shown.errors).to.deep.equal(['Row 4: invalid amount "45K"', 'Row 5: invalid amount "5 jt"', 'Row 6: invalid amount "12%"']);
        });
    });

    it('gives a row without a category the one used before with its description', async () => {
        const { columns } = await preview(SAMPLES['one signed amount'].text);
        await send('', ['Date,Description,Category,Amount,Type\n2026-01-05,COFFEE,snack,3,expense'], 'files');
        const { rows } = await preview(SAMPLES['one signed amount'].text, { ...columns, minus: 'expense', ...ANSWERS });
        expect(rows.map((row) => row.category)).to.deep.equal(['snack', 'salary']);
    });

    it('uses the zone of the browser for the day, and the preferred currency', async () => {
        const text = 'Date,Description,Debit,Credit,Currency\n2026-01-25,Tea,3,,\n2026-01-26,Pay,,9,EUR';
        const { columns } = await preview(text);
        const res = await send('', [text], 'files', [{ ...columns, ...ANSWERS }], 'Asia/Jakarta');
        expect(res).to.have.status(200);
        const saved = await ledger();
        expect(saved.map((row) => row.time.toISOString())).to.deep.equal(['2026-01-24T17:00:00.000Z', '2026-01-25T17:00:00.000Z']);
        expect(saved.map((row) => row.currency)).to.deep.equal(['idr', 'eur']);
    });

    describe('the columns field', () => {
        const { text } = SAMPLES['one signed amount'];
        const bad = {
            'a column that is not there': { date: 4 },
            'a column by name': { date: 'Date' },
            'one column used twice': { date: 0, description: 0 },
            'an unknown field': { date: 0, nested: {} },
            'an unknown layout': { layout: 'guess' },
            'an object as a category': { expenseCategory: { $ne: null } },
            'a list': [],
        };
        for (const [name, columns] of Object.entries(bad)) {
            it(`refuses ${name}`, async () => {
                expect(await send('/preview', [text], 'file', columns)).to.have.status(400);
                expect(await importFile(text, columns)).to.have.status(400);
            });
        }

        it('refuses __proto__ as a field, broken JSON and a list of the wrong length', async () => {
            const raw = (value) => chai.request(server).post('/api/transaction/import/csv').set('Cookie', cookie)
                .field('columns', value).attach('files', Buffer.from(text), 'a.csv');
            for (const value of ['[{"__proto__":{"date":0}}]', '{', '[]', '[null,null]', 'null']) {
                expect(await raw(value), value).to.have.status(400);
            }
            expect(await Transaction.countDocuments({ user })).to.equal(0);
        });

        it('refuses a category the user does not have', async () => {
            const { columns } = await preview(text);
            const shown = await preview(text, { ...columns, minus: 'expense', expenseCategory: 'not mine', incomeCategory: 'salary' });
            expect(shown.missing).to.deep.equal(['expenseCategory']);
            expect(await Category.countDocuments({ user, name: 'not mine' })).to.equal(0);
        });
    });

    describe('limits', () => {
        const full = (rows) => `Date,Description,Debit,Credit\n${'2026-01-25,Tea,3,\n'.repeat(rows)}`;
        it('keeps the row limit in the preview and the import', async () => {
            const { columns } = await preview(full(1));
            for (const res of [await send('/preview', [full(20_001)], 'file'), await importFile(full(20_001), { ...columns, ...ANSWERS })]) {
                expect(res).to.have.status(400);
                expect(res.body.message).to.match(/has more than 20,000 rows/);
            }
            expect(await Transaction.countDocuments({ user })).to.equal(0);
        });

        it('refuses a row over 64 KB, too many columns and a file that is no table', async () => {
            const messageFor = async (text) => (await send('/preview', [text], 'file')).body.message;
            expect(await messageFor(`${full(1)}2026-01-25,${'x'.repeat(70_000)},3,`)).to.match(/has a row over 64 KB/);
            expect(await messageFor(`Date,Description${',x'.repeat(100)}`)).to.match(/has more than 100 columns/);
            expect(await messageFor('hello\nworld')).to.match(/does not look like a table/);
        });
    });

    it('imports a recognised file saved with a byte order mark', async () => {
        const res = await send('', ['\uFEFFDescription,Amount,Type,Category,Date\nTea,3,expense,food,2026-01-05'], 'files');
        expect(res.body.data).to.include({ totalSuccess: 1, totalFailed: 0 });
    });

    it('needs a signed-in user', async () => {
        expect(await chai.request(server).post('/api/transaction/import/csv/preview').attach('file', Buffer.from('a,b'), 'a.csv')).to.have.status(401);
    });
});
