const chai = require('chai');
const chaiHttp = require('chai-http');
const moment = require('moment-timezone');
const { expect } = require('chai');
const server = require('./server');
const Snapshot = require('../models/snapshot.model');
const NetWorthSnapshot = require('../models/netWorthSnapshot.model');
const Category = require('../models/category.model');
const cache = require('../helpers/cache');

chai.use(chaiHttp);

describe('Year Recap Integration Tests', () => {
  let authCookie;
  let userId;
  const realNow = moment.now;

  const at = (iso) => { moment.now = () => +new Date(iso); };
  const snap = (yearMonth, over = {}) => Snapshot.create({
    user: userId, yearMonth, income: 1000, expense: 500, txCount: 5,
    byCategory: [{ category: 'food', total: 300, count: 3 }, { category: 'stocks', total: 200, count: 2 }],
    ...over,
  });
  const year = (y, count = 12) => Promise.all(
    Array.from({ length: count }, (_, i) => snap(`${y}-${String(i + 1).padStart(2, '0')}`)));
  const worth = (yearMonth, netWorth) => NetWorthSnapshot.create({ user: userId, yearMonth, assets: netWorth, liabilities: 0, netWorth });
  const get = async (qs = '') => {
    cache.invalidateUser(String(userId));
    return chai.request(server).get(`/api/transaction/recap/year${qs}`).set('Cookie', authCookie);
  };
  const tile = (res, key) => res.body.data.tiles.find((t) => t.key === key);

  beforeEach(async () => {
    const user = { name: 'Year User', username: 'yearuser', email: 'year@example.com', password: 'password123' };
    await chai.request(server).post('/api/auth/register').send(user);
    const res = await chai.request(server).post('/api/auth/login').send({ username: user.username, password: user.password });
    authCookie = res.headers['set-cookie'];
    userId = res.body.data.user.id;
  });

  afterEach(() => { moment.now = realNow; });

  it('leaves the running month out and reads it in the caller timezone', async () => {
    await year(2026);
    at('2026-12-31T18:00:00Z');
    const utc = await get('?year=2026&tz=UTC');
    const jakarta = await get('?year=2026&tz=Asia/Jakarta');
    expect(utc.body.data).to.include({ monthsCovered: 11, inProgress: true });
    expect(jakarta.body.data).to.include({ monthsCovered: 12, inProgress: false });
  });

  it('defaults to the finished year until the new one has enough months', async () => {
    await year(2026);
    for (const [now, expected] of [['2027-01-05', 2026], ['2027-03-31', 2026], ['2027-04-01', 2027]]) {
      at(`${now}T12:00:00Z`);
      expect((await get()).body.data.year, now).to.equal(expected);
    }
  });

  it('does not count savings outflow as spending', async () => {
    at('2027-01-05T12:00:00Z');
    await year(2026);
    await Category.updateOne({ user: userId, name: 'stocks' }, { $set: { group: 'savings', type: 'expense' } }, { upsert: true });
    const res = await get('?year=2026');
    expect(tile(res, 'expense').value).to.equal(3600);
    expect(res.body.data.topCategories.map((c) => c.category)).to.deep.equal(['food']);
  });

  it('ignores months whose transactions were all deleted', async () => {
    at('2027-01-05T12:00:00Z');
    await snap('2026-01');
    await snap('2026-02', { income: 0, expense: 0, txCount: 0, byCategory: [] });
    await snap('2026-03', { income: 0, expense: 0, txCount: 0, byCategory: [] });
    expect((await get('?year=2026')).body.data).to.include({ available: false, monthsCovered: 1 });
  });

  it('changes the fingerprint when an amount changes but no count does', async () => {
    at('2027-01-05T12:00:00Z');
    await year(2026);
    const first = (await get('?year=2026')).body.data.fingerprint;
    expect((await get('?year=2026')).body.data.fingerprint).to.equal(first);
    await Snapshot.updateOne({ user: userId, yearMonth: '2026-02' }, { $set: { expense: 900 } });
    expect((await get('?year=2026')).body.data.fingerprint).to.not.equal(first);
  });

  it('takes the nearest earlier net-worth reading at each end', async () => {
    at('2027-01-05T12:00:00Z');
    await year(2026);
    await worth('2025-11', 1000);
    await worth('2026-10', 1500);
    expect(tile(await get('?year=2026'), 'netWorth')).to.include({ baseline: 1000, value: 1500 });
  });

  it('quotes no net worth from a reading too old to describe the year end', async () => {
    at('2027-01-05T12:00:00Z');
    await year(2026);
    await worth('2025-11', 1000);
    await worth('2026-04', 1500);
    expect(tile(await get('?year=2026'), 'netWorth')).to.equal(undefined);
  });

  it('rejects a malformed year and requires authentication', async () => {
    expect(await get('?year=26')).to.have.status(400);
    expect(await chai.request(server).get('/api/transaction/recap/year')).to.have.status(401);
  });
});
