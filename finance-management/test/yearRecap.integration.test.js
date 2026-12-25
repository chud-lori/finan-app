const chai = require('chai');
const chaiHttp = require('chai-http');
const moment = require('moment-timezone');
const { expect } = require('chai');
const server = require('./server');
const Snapshot = require('../models/snapshot.model');
const NetWorthSnapshot = require('../models/netWorthSnapshot.model');
const Category = require('../models/category.model');
const Transaction = require('../models/transaction.model');
const cache = require('../helpers/cache');
const Goal = require('../models/goal.model');
const Project = require('../models/project.model');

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
    await Snapshot.updateMany({ user: userId }, { $set: { 'byCategory.1.category': 'Stocks' } });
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

  it('covers figures that appear only outside the totals', async () => {
    at('2027-01-05T12:00:00Z');
    await year(2026);
    const first = (await get('?year=2026')).body.data.fingerprint;
    await Snapshot.updateOne({ user: userId, yearMonth: '2026-04' }, { $inc: { income: 100 } });
    await Snapshot.updateOne({ user: userId, yearMonth: '2026-05' }, { $inc: { income: -100 } });
    expect((await get('?year=2026')).body.data.fingerprint).to.not.equal(first);
  });

  it('compares with the same months a year earlier', async () => {
    at('2027-01-05T12:00:00Z');
    await Promise.all([year(2026), year(2025)]);
    expect(tile(await get('?year=2026'), 'expense').baseline).to.equal(3600);
  });

  it('serves a new month once it completes, without waiting for the cache', async () => {
    await year(2026);
    const read = () => chai.request(server).get('/api/transaction/recap/year?year=2026').set('Cookie', authCookie);
    at('2026-11-30T23:59:00Z');
    expect((await read()).body.data.monthsCovered).to.equal(10);
    at('2026-12-01T00:01:00Z');
    expect((await read()).body.data.monthsCovered).to.equal(11);
  });

  it('rebuilds an old month that has a total but no category rows', async () => {
    at('2027-01-05T12:00:00Z');
    await year(2026);
    await Category.updateOne({ user: userId, name: 'stocks' }, { $set: { group: 'savings', type: 'expense' } }, { upsert: true });
    await Snapshot.updateOne({ user: userId, yearMonth: '2026-03' }, { $set: { byCategory: [] } });
    const row = { user: userId, description: 'x', currency: 'usd', time: new Date('2026-03-10T00:00:00Z'), transaction_timezone: 'UTC' };
    await Transaction.insertMany([
      { ...row, type: 'income', category: 'salary', amount: 1000 },
      { ...row, type: 'expense', category: 'food', amount: 300 },
      { ...row, type: 'expense', category: 'stocks', amount: 200 },
    ]);
    expect(tile(await get('?year=2026'), 'expense').value).to.equal(3600);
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

  it('compares with no opening reading older than the limit', async () => {
    at('2027-01-05T12:00:00Z');
    await year(2026);
    await worth('2025-08', 1000);
    await worth('2026-12', 1500);
    expect(tile(await get('?year=2026'), 'netWorth')).to.include({ baseline: null, value: 1500 });
  });

  describe('story figures', () => {
    const story = async (qs = '?year=2026&tz=UTC') => (await get(qs)).body.data.story;
    const spend = (iso, amount, over = {}) => Transaction.create({
      user: userId, description: 'x', currency: 'usd', type: 'expense', category: 'food',
      transaction_timezone: 'UTC', time: new Date(iso), amount, ...over,
    });

    beforeEach(async () => {
      at('2027-01-05T12:00:00Z');
      await year(2026);
    });

    it('reports savings outflow as invested', async () => {
      await Category.updateOne({ user: userId, name: 'stocks' }, { $set: { group: 'savings', type: 'expense' } }, { upsert: true });
      expect(await story()).to.deep.include({
        income: 12000, expense: 3600, kept: 8400,
        invested: { amount: 2400, categories: [{ category: 'stocks', total: 2400 }] },
      });
    });

    it('counts days in a row in the caller timezone and inside the year', async () => {
      await spend('2025-12-31T12:00:00Z', 1);
      await spend('2026-01-01T12:00:00Z', 1);
      await spend('2026-01-02T20:00:00Z', 1);
      await spend('2026-01-04T12:00:00Z', 1);
      expect((await story()).longestRun).to.equal(2);
      expect((await story('?year=2026&tz=Asia/Jakarta')).longestRun).to.equal(2);
      await spend('2026-01-02T12:00:00Z', 1);
      expect((await story('?year=2026&tz=Asia/Jakarta')).longestRun).to.equal(4);
    });

    it('sums a project inside the year and drops its budget when it runs past it', async () => {
      const [trip, move] = await Project.create([
        { user: userId, name: 'Trip', budget: 500, startDate: '2026-02-01' },
        { user: userId, name: 'Move', budget: 900, startDate: '2026-12-01' },
      ]);
      await Project.create({ user: userId, name: 'Empty', startDate: '2026-02-01' });
      await spend('2026-02-03T12:00:00Z', 300, { project: trip._id });
      await spend('2026-12-30T12:00:00Z', 100, { project: move._id });
      await spend('2027-01-02T12:00:00Z', 700, { project: move._id });
      expect((await story()).projects).to.deep.equal([
        { name: 'Trip', spent: 300, count: 1, budget: 500 },
        { name: 'Move', spent: 100, count: 1, budget: null },
      ]);
    });

    const goalFrom = (iso, over) => Goal.collection.insertOne({
      user: new Transaction.base.Types.ObjectId(String(userId)), description: 'Goal', price: 100, savedAmount: 100, achieve: 1,
      createdAt: new Date(iso), updatedAt: new Date('2026-08-01'), ...over,
    });

    it('reads goals as they stand, for the current recap only', async () => {
      await goalFrom('2026-05-01', { description: 'Laptop', price: 200, savedAmount: 50, achieve: 0 });
      expect((await story()).goals).to.deep.equal([{ name: 'Laptop', saved: 50, target: 200, reached: false }]);
      await year(2025);
      expect((await story('?year=2025&tz=UTC')).goals).to.deep.equal([]);
    });

    it('leaves out goals reached in an older year or started after this one', async () => {
      await goalFrom('2024-06-01', { description: 'Old' });
      await goalFrom('2027-01-03', { description: 'Next year' });
      await goalFrom('2026-06-01', { description: 'This year' });
      expect((await story()).goals.map((g) => g.name)).to.deep.equal(['This year']);
    });

    it('does not tell savings outflow again as a project cost', async () => {
      await Category.updateOne({ user: userId, name: 'stocks' }, { $set: { group: 'savings', type: 'expense' } }, { upsert: true });
      const house = await Project.create({ user: userId, name: 'House', budget: 6000, startDate: '2026-02-01' });
      await spend('2026-02-03T12:00:00Z', 100, { project: house._id });
      await spend('2026-02-04T12:00:00Z', 5000, { project: house._id, category: 'Stocks' });
      expect((await story()).projects).to.deep.equal([{ name: 'House', spent: 100, count: 1, budget: null }]);
    });

    it('accepts a timezone in any letter case', async () => {
      await spend('2026-01-01T12:00:00Z', 1);
      expect((await story('?year=2026&tz=asia/jakarta')).longestRun).to.equal(1);
    });

    it('never shows another user\'s goals, projects or days', async () => {
      const other = new Transaction.base.Types.ObjectId();
      const theirs = await Project.create({ user: other, name: 'Theirs', budget: 10, startDate: '2026-01-01' });
      await Goal.create({ user: other, description: 'Theirs', price: 10 });
      await spend('2026-03-01T12:00:00Z', 5, { user: other, project: theirs._id });
      expect(await story()).to.deep.include({ goals: [], projects: [], longestRun: 0 });
    });

    it('shows every kind of edit without waiting for the cache', async () => {
      at('2026-12-15T12:00:00Z');
      const send = (method, path, body) => chai.request(server)[method](path).set('Cookie', authCookie).send(body);
      const read = async () => (await send('get', '/api/transaction/recap/year?year=2026&tz=UTC')).body.data.story;
      const goal = await goalFrom('2026-05-01', { price: 500, savedAmount: 50, achieve: 0 });
      const trip = await Project.create({ user: userId, name: 'Trip', startDate: '2026-02-01' });
      const tx = await spend('2026-02-03T12:00:00Z', 300);
      await worth('2026-11', 100);
      expect((await read()).goals[0].saved).to.equal(50);

      expect(await send('patch', `/api/goal/${goal.insertedId}`, { savedAmount: 120 })).to.have.status(200);
      expect((await read()).goals[0].saved).to.equal(120);

      expect(await send('post', '/api/recommendations/allocate', { goalId: String(goal.insertedId), amount: 30, source: 'surplus', sourceKey: '2026-11' })).to.have.status(200);
      expect((await read()).goals[0].saved).to.equal(150);

      expect(await send('post', `/api/projects/${trip._id}/tag`, { transactionIds: [String(tx._id)] })).to.have.status(200);
      expect((await read()).projects[0]).to.include({ name: 'Trip', spent: 300 });
      expect(await send('patch', `/api/projects/${trip._id}`, { name: 'Holiday' })).to.have.status(200);
      expect((await read()).projects[0].name).to.equal('Holiday');
      expect(await send('delete', `/api/projects/${trip._id}/tag/${tx._id}`)).to.have.status(200);
      expect((await read()).projects).to.deep.equal([]);

      expect(await send('delete', `/api/goal/${goal.insertedId}`)).to.have.status(200);
      expect((await read()).goals).to.deep.equal([]);
    });

    it('shows a saved net worth without waiting for the cache', async () => {
      at('2026-12-31T12:00:00Z');
      const send = (method, path, body) => chai.request(server)[method](path).set('Cookie', authCookie).send(body);
      const read = async () => (await send('get', '/api/transaction/recap/year?year=2026&tz=Pacific/Kiritimati')).body.data.story;
      await worth('2026-12', 100);
      expect((await read()).netWorth.end).to.equal(100);
      expect(await send('put', '/api/networth?tz=UTC', { assets: [{ label: 'Cash', amount: 900, type: 'cash' }], liabilities: [] })).to.have.status(200);
      expect((await read()).netWorth.end).to.equal(900);
    });
  });

  it('rejects a malformed year and requires authentication', async () => {
    expect(await get('?year=26')).to.have.status(400);
    expect(await chai.request(server).get('/api/transaction/recap/year')).to.have.status(401);
  });
});
