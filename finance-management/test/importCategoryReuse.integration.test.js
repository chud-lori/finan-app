// A CSV reuses a handful of category names across thousands of rows, so the category has to be
// resolved once per distinct name rather than once per row.
const chai = require('chai');
const chaiHttp = require('chai-http');
const { expect } = require('chai');
const server = require('./server');
const Category = require('../models/category.model');

chai.use(chaiHttp);

describe('CSV import category resolution', () => {
    let authCookie;

    beforeEach(async () => {
        const creds = {
            name: 'Import Reuse', username: 'importreuse',
            email: 'importreuse@example.com', password: 'password123',
        };
        await chai.request(server).post('/api/auth/register').send(creds);
        const login = await chai.request(server).post('/api/auth/login')
            .send({ username: creds.username, password: creds.password });
        authCookie = login.headers['set-cookie'];
    });

    it('upserts once per distinct category, not once per row', async () => {
        const CATEGORIES = ['food', 'transport', 'utility'];
        const ROWS = 60;
        const csv = ['Date & Time,Description,Category,Amount,Type']
            .concat(Array.from({ length: ROWS }, (_, i) =>
                `2026-01-05 10:00:00,row ${i},${CATEGORIES[i % CATEGORIES.length]},10,expense`))
            .join('\n');

        const real = Category.findOneAndUpdate;
        let upserts = 0;
        Category.findOneAndUpdate = function (...args) {
            upserts += 1;
            return real.apply(this, args);
        };

        let res;
        try {
            res = await chai.request(server)
                .post('/api/transaction/import/csv')
                .set('Cookie', authCookie)
                .attach('files', Buffer.from(csv, 'utf8'), 'rows.csv');
        } finally {
            Category.findOneAndUpdate = real;
        }

        expect(res).to.have.status(200);
        expect(res.body.data.files[0].success, 'every row must still import').to.equal(ROWS);
        expect(upserts).to.equal(CATEGORIES.length);

        // The rows still land under their own categories, so the reuse is not collapsing them.
        const names = (await Category.find({ name: { $in: CATEGORIES } }).lean()).map(c => c.name);
        expect(names.sort()).to.deep.equal([...CATEGORIES].sort());
    });
});
