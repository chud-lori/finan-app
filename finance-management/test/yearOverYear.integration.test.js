const chai = require('chai');
const chaiHttp = require('chai-http');
const { expect } = require('chai');
const server = require('./server');
const Snapshot = require('../models/snapshot.model');
const Category = require('../models/category.model');

chai.use(chaiHttp);

describe('Year-over-Year Integration Tests', () => {
  let authCookie;
  let userId;

  beforeEach(async () => {
    const testUser = { name: 'YoY User', username: 'yoyuser', email: 'yoy@example.com', password: 'password123' };
    await chai.request(server).post('/api/auth/register').send(testUser);
    const loginRes = await chai.request(server).post('/api/auth/login')
      .send({ username: testUser.username, password: testUser.password });
    authCookie = loginRes.headers['set-cookie'];
    userId = loginRes.body.data.user.id;
  });

  const get = (month) => chai.request(server)
    .get(`/api/transaction/year-over-year?month=${month}`)
    .set('Cookie', authCookie);

  it('compares a month against the same month a year earlier', async () => {
    await Snapshot.create({
      user: userId, yearMonth: '2025-07', income: 8_000_000, expense: 5_000_000, txCount: 15,
      byCategory: [
        { category: 'food', total: 2_000_000, count: 10 },
        { category: 'transport', total: 3_000_000, count: 5 },
      ],
    });
    await Snapshot.create({
      user: userId, yearMonth: '2026-07', income: 10_000_000, expense: 6_000_000, txCount: 20,
      byCategory: [
        { category: 'food', total: 3_500_000, count: 12 },
        { category: 'transport', total: 2_500_000, count: 5 },
      ],
    });

    const res = await get('2026-07');

    expect(res).to.have.status(200);
    expect(res.body.data.available).to.equal(true);
    expect(res.body.data.yearMonth).to.equal('2026-07');
    expect(res.body.data.baselineYearMonth).to.equal('2025-07');
    expect(res.body.data.spend).to.equal(6_000_000);
    expect(res.body.data.baselineSpend).to.equal(5_000_000);
    expect(res.body.data.spendDelta).to.equal(1_000_000);
    expect(res.body.data.income).to.equal(10_000_000);
    expect(res.body.data.incomeDelta).to.equal(2_000_000);
  });

  it('ranks category movers by the size of the move, in both directions', async () => {
    await Snapshot.create({
      user: userId, yearMonth: '2025-07', income: 8_000_000, expense: 5_000_000, txCount: 15,
      byCategory: [
        { category: 'food', total: 2_000_000, count: 10 },
        { category: 'transport', total: 3_000_000, count: 5 },
      ],
    });
    await Snapshot.create({
      user: userId, yearMonth: '2026-07', income: 10_000_000, expense: 6_000_000, txCount: 20,
      byCategory: [
        { category: 'food', total: 3_500_000, count: 12 },
        { category: 'transport', total: 2_500_000, count: 5 },
      ],
    });

    const { movers } = (await get('2026-07')).body.data;

    expect(movers.map((m) => m.category)).to.deep.equal(['food', 'transport']);
    expect(movers[0].delta).to.equal(1_500_000);
    expect(movers[0].baselineTotal).to.equal(2_000_000);
    // A category that fell keeps its sign rather than being sorted away.
    expect(movers[1].delta).to.equal(-500_000);
  });

  // Money moved into savings is not spending, and the two figures render on one screen.
  it('leaves savings-group categories out of the spending figure', async () => {
    // 'investment' is already seeded as a default category on register, so this moves it.
    await Category.updateOne(
      { user: userId, name: 'investment' },
      { $set: { type: 'expense', group: 'savings', groupOverridden: true } },
      { upsert: true },
    );
    await Snapshot.create({
      user: userId, yearMonth: '2025-07', income: 8_000_000, expense: 5_000_000, txCount: 15,
      byCategory: [
        { category: 'food', total: 2_000_000, count: 10 },
        { category: 'investment', total: 3_000_000, count: 1 },
      ],
    });
    await Snapshot.create({
      user: userId, yearMonth: '2026-07', income: 8_000_000, expense: 6_000_000, txCount: 15,
      byCategory: [
        { category: 'food', total: 2_000_000, count: 10 },
        { category: 'investment', total: 4_000_000, count: 1 },
      ],
    });

    const data = (await get('2026-07')).body.data;

    expect(data.spend).to.equal(2_000_000);
    expect(data.baselineSpend).to.equal(2_000_000);
    expect(data.spendDelta).to.equal(0);
    expect(data.movers.map((m) => m.category)).to.not.include('investment');
  });

  it('reports unavailable rather than a total collapse when last year has no snapshot', async () => {
    await Snapshot.create({
      user: userId, yearMonth: '2026-07', income: 10_000_000, expense: 6_000_000, txCount: 20,
      byCategory: [{ category: 'food', total: 3_000_000, count: 12 }],
    });

    const res = await get('2026-07');

    expect(res).to.have.status(200);
    expect(res.body.data.available).to.equal(false);
    expect(res.body.data.baselineYearMonth).to.equal('2025-07');
    expect(res.body.data).to.not.have.property('spendDelta');
  });

  it('rejects a malformed month', async () => {
    const res = await get('2026-13');
    expect(res).to.have.status(400);
  });

  it('returns 401 without a session', async () => {
    const res = await chai.request(server).get('/api/transaction/year-over-year?month=2026-07');
    expect(res).to.have.status(401);
  });
});
