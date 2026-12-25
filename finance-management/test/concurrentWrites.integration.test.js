// The suite's database is standalone, where transactions never run. Production is a replica set.
const chai = require('chai');
const chaiHttp = require('chai-http');
const { expect } = require('chai');
const mongoose = require('mongoose');
const moment = require('moment-timezone');
const { MongoMemoryReplSet } = require('mongodb-memory-server');
const server = require('./server');
const { drainBackgroundJobs } = require('../helpers/backgroundJobs');
const Balance = require('../models/balance.model');
const Transaction = require('../models/transaction.model');

chai.use(chaiHttp);

describe('Concurrent writes on a replica set', () => {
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
    });

    after(async () => {
        await drainBackgroundJobs();
        await mongoose.disconnect();
        await mongoose.connect(suiteUri);
        await replicaSet.stop();
    });

    it('saves every entry, and the balance stays starting plus ledger', async () => {
        await chai.request(server).post('/api/auth/register')
            .send({ name: 'racer', username: 'racer', email: 'racer@example.com', password: 'password123' });
        const login = await chai.request(server).post('/api/auth/login').send({ username: 'racer', password: 'password123' });
        const cookie = login.headers['set-cookie'];
        const user = login.body.data.user.id;
        const add = (type) => chai.request(server).post('/api/transaction').set('Cookie', cookie).send({
            description: 'Entry', amount: 10, type, category: 'food', currency: 'usd', transaction_timezone: 'UTC',
            time: moment.utc().format('YYYY-MM-DD HH:mm:ss'),
        });

        for (let round = 1; round <= 5; round++) {
            const results = await Promise.all([
                add('income'), add('expense'), add('expense'),
                chai.request(server).put('/api/profile/balance').set('Cookie', cookie).send({ amount: 1000 + round }),
                chai.request(server).post('/api/profile/reconcile-balance').set('Cookie', cookie),
            ]);
            expect(results.map(r => r.status)).to.deep.equal([201, 201, 201, 200, 200]);

            const balance = await Balance.findOne({ user }).lean();
            const rows = await Transaction.find({ user }).lean();
            expect(rows).to.have.length(round * 3);
            const net = rows.reduce((sum, t) => sum + (t.type === 'income' ? t.amount : -t.amount), 0);
            expect(balance.amount).to.equal(balance.starting + net);
        }
    });
});
