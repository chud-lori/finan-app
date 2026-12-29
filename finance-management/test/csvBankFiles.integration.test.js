const chai = require('chai');
const chaiHttp = require('chai-http');
const { expect } = require('chai');
const server = require('./server');
const { findTable, guessColumns } = require('../helpers/csvColumns');
const { csvText } = require('../helpers/csvReader');
const Preference = require('../models/preference.model');
const Transaction = require('../models/transaction.model');

chai.use(chaiHttp);

const CREDS = { name: 'banker', username: 'banker', email: 'banker@example.com', password: 'password123' };
const ANSWERS = { expenseCategory: 'food', incomeCategory: 'salary' };
const TWO = 'Date,Description,Debit,Credit';

let cookie;
let user;

const bytes = (text) => (Buffer.isBuffer(text) ? text : Buffer.from(text));
const send = (path, field, text, columns, timezone = 'UTC') => {
    const request = chai.request(server).post(`/api/transaction/import/csv${path}`).set('Cookie', cookie).field('userTimezone', timezone);
    if (columns !== undefined) request.field('columns', JSON.stringify(columns));
    return request.attach(field, bytes(text), 'bank.csv');
};
const preview = async (text, columns) => (await send('/preview', 'file', text, columns)).body;
const signed = (row) => (row.type === 'income' ? row.amount : -row.amount);

/** Guesses, adds the picks, previews, imports, and checks that both agree. */
const readFile = async (text, picks = {}, timezone) => {
    const guess = (await preview(text)).data;
    const columns = { ...guess.columns, ...ANSWERS, ...picks };
    const shown = (await preview(text, columns)).data;
    expect(shown.missing).to.deep.equal([]);
    const res = await send('', 'files', text, [columns], timezone);
    expect(res.body.data.files[0]).to.include({ success: shown.ready, failed: shown.failed });
    const saved = await Transaction.find({ user }).sort({ _id: 1 }).lean();
    const rows = (list) => list.map((row) => [row.description, signed(row), row.currency]);
    expect(rows(saved.slice(0, shown.rows.length))).to.deep.equal(rows(shown.rows));
    return { guess, shown, rows: shown.rows.map((row) => [row.day, row.description, signed(row)]) };
};

describe('CSV files from banks', () => {
    beforeEach(async () => {
        await chai.request(server).post('/api/auth/register').send(CREDS);
        const login = await chai.request(server).post('/api/auth/login').send({ username: CREDS.username, password: CREDS.password });
        cookie = login.headers['set-cookie'];
        user = login.body.data.user.id;
        await chai.request(server).get('/api/transaction/category').set('Cookie', cookie);
    });

    describe('time spent on finding the table', () => {
        const MB5 = 5 * 1024 * 1024;
        const files = {
            'a header that repeats one letter': `x,${'d '.repeat(8_000)}`,
            'one long line of letters': `x,${'d '.repeat(MB5 / 2)}`,
            'many long lines of letters': `x,${'d '.repeat(12_000)}\n`.repeat(200),
            'only quotes': '"'.repeat(MB5),
            'lines of quotes': `${'"'.repeat(25_000)}\n`.repeat(200),
            'only separators': ','.repeat(MB5),
            'lines of separators': `${';'.repeat(25_000)}\n`.repeat(200),
            'only spaces': ' '.repeat(MB5),
            'lines of spaces and quotes': `${' '.repeat(12_000)}"${' "'.repeat(6_000)}\n`.repeat(200),
            'dates in one title line': `${'01/01/2026 '.repeat(2_000)}\n`.repeat(200),
            'line breaks': '\n'.repeat(MB5),
            'line breaks under a header': `Date,Amount${'\n'.repeat(MB5)}`,
            'Windows line breaks under a header': `Date,Amount${'\r\n'.repeat(MB5 / 2)}`,
            'rows of spaces under a header': `Date,Amount${'\n '.repeat(MB5 / 2)}`,
        };
        for (const [name, text] of Object.entries(files)) {
            it(`is short for ${name}`, () => {
                const buffer = Buffer.from(text);
                const start = performance.now();
                const table = findTable(buffer);
                if (table) guessColumns(table);
                expect(performance.now() - start).to.be.below(500);
            });
        }

        it('leaves other requests a turn while a file of line breaks is read', async () => {
            let longest = 0;
            let last = performance.now();
            const timer = setInterval(() => {
                longest = Math.max(longest, performance.now() - last);
                last = performance.now();
            }, 5);
            const res = await send('/preview', 'file', `${TWO}\n2026-01-25,Tea,3,${'\n'.repeat(MB5 - 100)}`);
            clearInterval(timer);
            expect(res).to.have.status(200);
            expect(longest).to.be.below(500);
        });
    });

    describe('what a file proves', () => {
        it('takes no decimal mark from a row that is not saved', async () => {
            const text = 'Tanggal;Keterangan;Debet;Kredit\n25/01/2026;Kopi;25.000;\n26/01/2026;Gaji;;500.000\n;Rata-rata per hari;1234.5;';
            expect((await preview(text)).data.questions.map((question) => question.field)).to.deep.equal(['decimal']);
            expect((await readFile(text, { decimal: ',' })).rows).to.deep.equal([['2026-01-25', 'Kopi', -25000], ['2026-01-26', 'Gaji', 500000]]);
        });

        it('takes no sign, example or category question from one either', async () => {
            const text = 'Date,Description,Category,Amount\nTotal,Everything,,-9.00\n2026-01-25,Tea,food,3.00';
            const { questions, needsCategory } = (await preview(text)).data;
            expect(needsCategory).to.equal(false);
            expect(questions[0]).to.include({ field: 'minus', example: '3.00', sameForAll: true });
        });
    });

    describe('signs', () => {
        for (const dash of ['\u2010', '\u2011', '\u2012', '\u2013', '\u2014', '\u2015', '\u2212', '\uFF0D', '\uFE63', '\u00AD']) {
            it(`reads U+${dash.codePointAt(0).toString(16)} as a minus`, async () => {
                const { rows } = await readFile(`Date,Description,Amount\n2026-01-25,Tea,${dash}3.50\n2026-01-26,Pay,9.00`, { minus: 'expense' });
                expect(rows).to.deep.equal([['2026-01-25', 'Tea', -3.5], ['2026-01-26', 'Pay', 9]]);
            });
        }

        for (const cell of ['\uFFFD3.50', '~3.50', '#3.50', '3.50*', '>3.50']) {
            it(`refuses "${cell}"`, async () => {
                const { shown } = await readFile(`Date,Description,Amount\n2026-01-25,Tea,${cell}\n2026-01-26,Pay,9.00\n2026-01-26,Pay,8.00`, { minus: 'expense' });
                expect(shown.errors).to.deep.equal([`Row 2: invalid amount "${cell}"`]);
            });
        }

        it('reads a file that is not UTF-8 as Windows-1252, with picked columns and with known ones', async () => {
            const { rows } = await readFile(Buffer.from('Date,Description,Amount\n2026-01-25,Caf\xe9,\x963.50\n2026-01-26,Pay,9.00', 'latin1'), { minus: 'expense' });
            expect(rows[0]).to.deep.equal(['2026-01-25', 'Café', -3.5]);
            await Transaction.deleteMany({ user });
            await send('', 'files', Buffer.from('Description,Amount,Type,Category,Date\nCaf\xe9,3,expense,food,2026-01-05', 'latin1'));
            expect((await Transaction.findOne({ user }).lean()).description).to.equal('Café');
        });
    });

    describe('the alphabet of a file', () => {
        // The same bytes are in lib/csvPreview.test.js of the frontend.
        const samples = [
            [[0x43, 0xc3, 0xa9, 0xc3, 0xa8, 0x96], 'C\u00e9\u00e8\ufffd'],
            [[0x43, 0xe9, 0x96], 'C\u00e9\u2013'],
            [[0x43, 0xc3, 0xa9, 0xe9, 0x2c, 0xe9], 'C\u00c3\u00a9\u00e9,\u00e9'],
        ];
        it('is UTF-8 unless more letters are broken than whole', () => {
            for (const [raw, text] of samples) expect(csvText(Buffer.from(raw))).to.equal(text);
        });
    });

    describe('quotes', () => {
        it('keeps every row after a stray quote, and shows it the same way in the sample', async () => {
            const text = `${TWO}\n2026-01-25,TV 24" LG,300,\n2026-01-26,Tea,3,\n2026-01-27,Pipe 2" wide,4,\n2026-01-28,Pay,,900`;
            const { guess, shown } = await readFile(text);
            expect(shown).to.include({ ready: 4, failed: 0 });
            expect(guess.sample[0]).to.deep.equal(['2026-01-25', 'TV 24" LG', '300', '']);
        });

        it('keeps them in a file with known names too', async () => {
            const res = await send('', 'files', 'Description,Amount,Type,Category,Date\nTV 24" LG,300,expense,food,2026-01-05\nTea,3,expense,food,2026-01-06\nPipe 2" wide,4,expense,food,2026-01-07');
            expect(res.body.data).to.include({ totalSuccess: 3, totalFailed: 0 });
        });

        for (const [name, row] of [['never closes', '2026-01-26,"LG TV,3,\n2026-01-27,Tea,4,'], ['closes in the middle of a cell', '2026-01-26,"LG" TV,3,'], ['closes in a later row', '2026-01-26,"LG TV,3,\n2026-01-27,Tea",4,']]) {
            it(`refuses the file and names the row when a quote ${name}`, async () => {
                const text = `${TWO}\n2026-01-25,Pay,,9\n${row}`;
                const { columns } = (await preview(`${TWO}\n2026-01-25,Pay,,9\n2026-01-25,Tea,3,`)).data;
                for (const res of [await send('/preview', 'file', text, { ...columns, ...ANSWERS }), await send('', 'files', text, [{ ...columns, ...ANSWERS }])]) {
                    expect(res).to.have.status(400);
                    expect(res.body.message).to.equal('"bank.csv" has a quote mark in row 3 that does not close where its cell ends. Nothing was imported.');
                }
                expect(await Transaction.countDocuments({ user })).to.equal(0);
            });
        }

        it('still reads doubled quotes and text over several lines', async () => {
            const { rows } = await readFile(`${TWO}\n2026-01-25,"The ""big"" one,\nwith tea",3,\n2026-01-26,Pay,,9`);
            expect(rows[0][1]).to.equal('The "big" one,\nwith tea');
        });

        it('reads a quoted description over several lines that mentions numbers, months or dates', async () => {
            const texts = ['GoFood\nMartabak 2, Teh 1', 'Trip\n12 March, 3 people', 'Refund\n25/01/2026, shop 4', 'Marble 2\nMay 3, Junk 4'];
            const { rows } = await readFile(`${TWO}\n${texts.map((text) => `2026-01-25,"${text}",3,`).join('\n')}\n2026-01-26,Pay,,9`);
            expect(rows.slice(0, 4).map(([, text]) => text)).to.deep.equal(texts);
        });

        it('unwraps cells written as a formula', async () => {
            const { rows } = await readFile('Date,Description,Debit,Credit\n="25/01/2026",="Tea",="1,200.50",\n="26/01/2026","=""Pay""",,="9.00"');
            expect(rows).to.deep.equal([['2026-01-25', 'Tea', -1200.5], ['2026-01-26', 'Pay', 9]]);
        });
    });

    describe('currency text', () => {
        const file = (tea, pay) => `${TWO}\n2026-01-25,Tea,${tea},\n2026-01-26,Pay,,${pay}`;
        for (const [name, code] of [['Amount in EUR', 'eur'], ['EUR Amount', 'eur'], ['Amount Euro', 'eur'], ['Jumlah Rupiah', 'idr'], ['Amount (CHF)', 'chf'], ['Amount US$', 'usd'], ['Amount All', 'idr'], ['Amount try', 'idr']]) {
            it(`takes ${code} from a column named ${name}`, async () => {
                const { shown } = await readFile(`Date,Description,${name}\n2026-01-25,Tea,-3.50\n2026-01-26,Pay,9.00`, { minus: 'expense' });
                expect(shown.rows.map((row) => row.currency)).to.deep.equal([code, code]);
            });
        }

        for (const [tea, pay, code] of [['€3.50', '9.00 Euro', 'eur'], ['C$3.50', 'CA$9.00', 'cad'], ['US$3.50', '9.00 USD', 'usd'], ['£3.50', 'GBP 9.00', 'gbp'], ['S$3.50', 'SGD 9.00', 'sgd'], ['RM3.50', 'MYR 9.00', 'myr'], ['Rp3.50', '9.00', 'idr']]) {
            it(`reads ${tea} and ${pay} as ${code}`, async () => {
                const { shown } = await readFile(file(tea, pay));
                expect(shown.rows.map((row) => row.currency)).to.deep.equal([code, code]);
            });
        }

        it('asks once which currency a plain $ is, unless the preferred one uses it', async () => {
            const text = file('$3.50', '$9.00');
            const [question] = (await preview(text)).data.questions;
            expect(question.field).to.equal('signCurrency');
            expect(question.options.map((option) => option.value)).to.include.members(['usd', 'sgd', 'aud']);
            expect((await readFile(text, { signCurrency: 'sgd' })).shown.rows[0].currency).to.equal('sgd');

            await Preference.updateOne({ user }, { $set: { currency: 'AUD' } }, { upsert: true });
            const again = (await preview(text)).data;
            expect(again.questions).to.deep.equal([]);
        });

        it('refuses text it does not know, and a column that says something else', async () => {
            const text = 'Date,Description,Debit,Credit,Currency\n2026-01-25,Tea,kr 3.50,,\n2026-01-25,Tea,€3.50,,USD\n2026-01-25,Tea,3.50,,Kroner\n2026-01-26,Pay,,9.00,€\n2026-01-26,Tea,4.00,,\n2026-01-26,Tea,4.00,,';
            const { shown } = await readFile(text);
            expect(shown.errors).to.deep.equal(['Row 2: invalid amount "kr 3.50"', 'Row 3: "€3.50" does not match the currency "USD"', 'Row 4: unknown currency "Kroner"']);
            expect(shown.rows.map((row) => row.currency)).to.deep.equal(['eur', 'idr', 'idr']);
        });
    });

    it('takes the currency its header names when the amounts do not', async () => {
        const { shown } = await readFile('Date,Description,Debit (C$),Credit (C$)\n2026-01-25,Tea,3.50,\n2026-01-26,Pay,,EUR 9.00');
        expect(shown.rows.map((row) => row.currency)).to.deep.equal(['cad', 'eur']);
    });

    it('refuses a row with more cells than the others, where a decimal comma may have split the amount', async () => {
        const { shown } = await readFile('Date,Description,Amount\n2026-01-25,Tea,3,50\n2026-01-26,Pay,9\n2026-01-27,Tea,4', { minus: 'expense' });
        expect(shown).to.include({ ready: 2, failed: 1 });
        expect(shown.errors).to.deep.equal(['Row 2: has more cells than the table has columns']);
    });

    describe('an unquoted comma inside a cell', () => {
        const HEADER = 'Date,Description,Amount,Note';
        const bad = ['25/01/2026,Meja, 24,-5.00,', '25/01/2026,Roti,-4,50,'];
        const problem = 'has more cells than the table has columns';

        it('refuses the row when the cell after it is empty, among good rows and alone', async () => {
            const { shown, rows } = await readFile([HEADER, ...bad, '26/01/2026,Tea,-3.00,', '27/01/2026,Pay,9.00,x'].join('\n'), { minus: 'expense' });
            expect(rows).to.deep.equal([['2026-01-26', 'Tea', -3], ['2026-01-27', 'Pay', 9]]);
            expect(shown.errors).to.deep.equal([`Row 2: ${problem}`, `Row 3: ${problem}`]);
            await Transaction.deleteMany({ user });
            for (const rowsOnly of [bad, [bad[0]], [bad[1]], Array(5).fill(bad[1])]) {
                const { columns } = (await preview([HEADER, '26/01/2026,Tea,-3.00,'].join('\n'))).data;
                const text = [HEADER, ...rowsOnly].join('\n');
                expect((await preview(text, { ...columns, ...ANSWERS, minus: 'expense' })).data, text).to.include({ ready: 0, failed: rowsOnly.length });
            }
        });

        it('keeps a file that ends every row with a separator', async () => {
            const { rows } = await readFile(`Date,Description,Amount,Balance\n25/01/2026,Tea,-3.00,97.00,\n26/01/2026,Pay,9.00,106.00,`, { minus: 'expense' });
            expect(rows.map(([, , amount]) => amount)).to.deep.equal([-3, 9]);
            await Transaction.deleteMany({ user });
            expect((await readFile(`${HEADER}\n25/01/2026,Tea,-3.00,,\n26/01/2026,Pay,9.00,ok,`, { minus: 'expense' })).shown).to.include({ ready: 2, failed: 0 });
        });
    });

    describe('guesses', () => {
        const guess = (text) => guessColumns(findTable(Buffer.from(text)));

        it('does not take a column of single letters as in or out because of its cells alone', async () => {
            const text = 'Date,Description,Amount,Status\n2026-01-25,Shoes,30.00,C\n2026-01-26,Tea,3.00,C';
            expect(guess(text)).to.include({ layout: 'sign', type: null, amount: 2 });
            expect((await preview(text)).data.questions[0]).to.include({ field: 'minus', example: '30.00', detail: 'Shoes' });
        });

        it('takes one when its header fits', () => {
            for (const header of ['Type', 'D/K', 'DB/CR', 'Debit/Credit', 'Jenis', 'S/H']) {
                const [out, into] = header === 'S/H' ? ['S', 'H'] : ['D', 'C'];
                expect(guess(`Date,Description,Amount,${header}\n2026-01-25,Shoes,30.00,${out}\n2026-01-26,Pay,3.00,${into}`), header).to.include({ layout: 'words', type: 3 });
            }
        });

        it('leaves the amount open when its own column cannot be read, instead of taking the balance', () => {
            for (const balance of ['Saldo', 'Balance', 'Kontostand', 'Running total', 'Remaining']) {
                expect(guess(`Date,Description,Amount,${balance}\n2026-01-25,Tea,see note,100.00\n2026-01-26,Pay,see note,109.00`), balance).to.include({ amount: null, layout: null });
                expect(guess(`Date,Description,${balance}\n2026-01-25,Tea,100.00`), balance).to.include(balance === 'Remaining' ? {} : { amount: null });
            }
        });

        it('finds the header of a short file under several dated lines', async () => {
            const { rows } = await readFile('Dari;01/12/2026\nSampai;31/12/2026\nDicetak;02/01/2027\nTanggal;Keterangan;Debet;Kredit\n05/12;Kopi;4,50;');
            expect(rows).to.deep.equal([['2026-12-05', 'Kopi', -4.5]]);
        });

        it('never drops rows above a footer that is followed by a date', () => {
            const table = findTable(Buffer.from('Buchung;Text;Soll;Haben\n25/01/2026;Tea;3,50;\n26/01/2026;Pay;;9,00\nTotal debit;Total credit;;\nPrinted;31/01/2026;;'));
            expect(table.names).to.deep.equal(['Buchung', 'Text', 'Soll', 'Haben']);
        });

        it('does not take a footer as the header', async () => {
            const text = 'Buchung;Text;Soll;Haben\n25/01/2026;Tea;3,50;\n26/01/2026;Pay;;9,00\nTotal debit;Total credit;;\n3,50;9,00;;';
            const table = findTable(Buffer.from(text));
            expect(table.names).to.deep.equal(['Buchung', 'Text', 'Soll', 'Haben']);
            expect(table.sample).to.have.length(4);
        });
    });

    describe('dates without a year', () => {
        const statement = (period, rows) => ['Informasi Rekening', "No. rekening : '0001", period, 'Mata Uang : Rp', '',
            'Tanggal Transaksi,Keterangan,Cabang,Jumlah,Saldo', ...rows,
            'Saldo Awal : ,"1,000,000.00"', 'Mutasi Debet : ,"25,000.00"', 'Saldo Akhir : ,"1,475,000.00"'].filter((line) => line !== null).join('\r\n');
        const DECEMBER = ['\'01/12,KOPI PAGI,\'0000,"25,000.00 DB","975,000.00"', '\'02/12,GAJI,\'0000,"500,000.00 CR","1,475,000.00"'];

        it('take it from the period above the table, which also settles the order', async () => {
            const { guess, shown, rows } = await readFile(statement('Periode : 01/12/2026 - 31/12/2026', DECEMBER));
            expect(guess.questions).to.deep.equal([]);
            expect(rows).to.deep.equal([['2026-12-01', 'KOPI PAGI', -25000], ['2026-12-02', 'GAJI', 500000]]);
            expect(shown).to.include({ ready: 2, failed: 3 });
            expect(shown.errors[0]).to.equal('Row 4: invalid date "Saldo Awal :"');
        });

        it('take it only from a line about the period, and ask when two of them disagree', async () => {
            const real = 'Periode : 01/12/2026 - 31/12/2026';
            const days = async (period) => (await readFile(statement(period, DECEMBER))).rows.map(([day]) => day);
            for (const period of [`Rekening dibuka 01/01/2025, login terakhir 31/12/2025\n${real}`, `${real}\n01/12/2026 s/d 31/12/2026`, 'Dari 01/12/2026 sampai 31/12/2026', '01 Des 2026 - 31 Des 2026']) {
                expect(await days(period), period).to.deep.equal(['2026-12-01', '2026-12-02']);
                await Transaction.deleteMany({ user });
            }
            for (const period of ['Rekening dibuka 01/01/2025, login terakhir 31/12/2025', `Periode promosi 01/12/2025 - 31/12/2025\n${real}`]) {
                expect((await preview(statement(period, DECEMBER))).data.missing, period).to.include('years');
            }
        });

        it('take the right one on each side of New Year', async () => {
            const rows = ['\'30/12,KOPI,\'0000,"25,000.00 DB",1', '\'02/01,GAJI,\'0000,"500,000.00 CR",1'];
            expect((await readFile(statement('Periode : 15/12/2026 - 14/01/2027', rows))).rows.map(([day]) => day)).to.deep.equal(['2026-12-30', '2027-01-02']);
        });

        it('are asked about when no period settles every row', async () => {
            const thisYear = new Date().getFullYear();
            for (const period of [null, 'Periode : 01/11/2026 - 30/11/2026', 'Dicetak 05/01/2027']) {
                const text = statement(period, DECEMBER);
                const { questions, missing } = (await preview(text)).data;
                expect(questions.map((question) => question.field), period).to.deep.equal(['dateOrder', 'years']);
                expect(missing).to.include.members(['dateOrder', 'years']);
                expect(questions[1].options[0].value).to.equal(String(thisYear));
            }
            const { rows } = await readFile(statement(null, DECEMBER), { dateOrder: 'dmy', years: String(thisYear - 1) });
            expect(rows.map(([day]) => day)).to.deep.equal([`${thisYear - 1}-12-01`, `${thisYear - 1}-12-02`]);
        });

        it('can be split over two years when the file holds December and January', async () => {
            const text = statement(null, ['\'30/12,KOPI,\'0000,"25,000.00 DB",1', '\'02/01,GAJI,\'0000,"500,000.00 CR",1']);
            const year = new Date().getFullYear();
            const question = (await preview(text)).data.questions.find(({ field }) => field === 'years');
            expect(question.options.map((option) => option.value)).to.include.members([String(year), `${year - 1}-${year}`]);
            expect((await readFile(text, { years: `${year - 1}-${year}` })).rows.map(([day]) => day)).to.deep.equal([`${year - 1}-12-30`, `${year}-01-02`]);
        });

        it('are read with the name of a month', async () => {
            const { rows } = await readFile(`Period 01/01/2026 to 31/01/2026\n${TWO}\n25 Jan,Tea,3,\nJan 26,Pay,,9`);
            expect(rows.map(([day]) => day)).to.deep.equal(['2026-01-25', '2026-01-26']);
        });

        it('are not mistaken for amounts', () => {
            expect(guessColumns(findTable(Buffer.from('Date,Description,Amount\n2026-01-25,Tea,4.10\n2026-01-26,Tea,5.10')))).to.include({ date: 0, amount: 2 });
        });
    });

    it('adds nothing when a file with dates only is imported again from another zone', async () => {
        const text = `${TWO}\n2026-01-25,Tea,3,\n2026-01-26,Pay,,9\n2026-01-27 10:00,Tea,4,`;
        const { shown } = await readFile(text, {}, 'Asia/Jakarta');
        for (const zone of ['America/New_York', 'Pacific/Auckland', 'UTC']) {
            const res = await send('', 'files', text.replace('\n2026-01-27 10:00,Tea,4,', ''), [shown.columns], zone);
            expect(res.body.data, zone).to.include({ totalSuccess: 0, totalSkipped: 2 });
        }
    });
});
