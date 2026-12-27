const { expect } = require('chai');
const mongoose = require('mongoose');
const logger = require('../helpers/logger');
const { dropDuplicateIndexes, DUPLICATES } = require('../helpers/dropDuplicateIndexes');

const names = async (Model) => (await Model.collection.indexes()).map((index) => index.name).sort();
// user_1_time_-1 names the keys { user: 1, time: -1 }.
const keysOf = (name) => Object.fromEntries([...name.matchAll(/([A-Za-z]+)_(-?1)/g)].map(([, key, order]) => [key, Number(order)]));
const addOld = () => Promise.all(DUPLICATES.map(({ Model, old }) => Model.collection.createIndex(keysOf(old))));

describe('Dropping duplicate indexes at startup', () => {
    const { warn } = logger;
    let warnings;

    beforeEach(async () => {
        warnings = [];
        logger.warn = (message) => warnings.push(message);
        await Promise.all(DUPLICATES.map(({ Model }) => Model.init()));
        await addOld();
    });

    afterEach(async () => {
        logger.warn = warn;
        // The rest of the suite shares these collections.
        await dropDuplicateIndexes();
        for (const { Model } of DUPLICATES) await Model.createIndexes();
    });

    it('drops the eight old indexes and leaves every other index in place', async () => {
        const dropped = [];
        for (const Model of new Set(DUPLICATES.map((entry) => entry.Model))) {
            await Model.collection.createIndex({ createdAt: 1 }, { name: 'added_by_hand' });
        }
        const before = await Promise.all(DUPLICATES.map(({ Model }) => names(Model)));

        await dropDuplicateIndexes();

        for (const [i, { Model }] of DUPLICATES.entries()) {
            const left = await names(Model);
            dropped.push(...before[i].filter((name) => !left.includes(name)).map((name) => `${Model.collection.name} ${name}`));
            expect(left).to.include('added_by_hand');
        }
        expect([...new Set(dropped)].sort()).to.deep.equal([
            'allocations user_1',
            'emailreports user_1',
            'networthsnapshots user_1_yearMonth_-1',
            'oauthtokens user_1',
            'projects user_1',
            'snapshots user_1_yearMonth_-1',
            'transactions user_1_time_-1',
            'transactions user_1_type_1_time_-1',
        ]);
        expect(warnings).to.deep.equal([]);
        for (const Model of new Set(DUPLICATES.map((entry) => entry.Model))) await Model.collection.dropIndex('added_by_hand');
    });

    it('keeps an old index when the one that covers it is missing or only partial', async () => {
        for (const { Model, covering } of DUPLICATES) {
            const { name } = (await Model.collection.indexes()).find((index) => JSON.stringify(index.key) === JSON.stringify(covering));
            await Model.collection.dropIndex(name);
        }
        const before = await Promise.all(DUPLICATES.map(({ Model }) => names(Model)));

        await dropDuplicateIndexes();
        expect(await Promise.all(DUPLICATES.map(({ Model }) => names(Model)))).to.deep.equal(before);

        const { Model, covering } = DUPLICATES[0];
        await Model.collection.createIndex(covering, { name: 'partial', partialFilterExpression: { income: { $gt: 0 } } });
        await dropDuplicateIndexes();
        expect(await names(Model)).to.deep.equal([...before[0], 'partial'].sort());
        await Model.collection.dropIndex('partial');
    });

    it('changes nothing on a second run', async () => {
        await dropDuplicateIndexes();
        const after = await Promise.all(DUPLICATES.map(({ Model }) => names(Model)));

        await dropDuplicateIndexes();

        expect(await Promise.all(DUPLICATES.map(({ Model }) => names(Model)))).to.deep.equal(after);
        expect(warnings).to.deep.equal([]);
    });

    it('skips a collection that does not exist', async () => {
        const [{ Model }] = DUPLICATES;
        await Model.collection.drop();

        await dropDuplicateIndexes();

        expect(warnings).to.deep.equal([]);
        expect(await mongoose.connection.db.listCollections({ name: Model.collection.name }).toArray()).to.deep.equal([]);
        await Model.createCollection();
    });

    it('logs a warning when one collection fails and still handles the rest', async () => {
        const { db } = mongoose.connection;
        const [first, ...rest] = DUPLICATES;
        const { name } = first.Model.collection;
        await first.Model.collection.drop();
        // A view has no indexes to list, so the server refuses the request.
        await db.createCollection(name, { viewOn: 'users', pipeline: [] });
        try {
            await dropDuplicateIndexes();
        } finally {
            await db.dropCollection(name);
            await db.dropCollection('system.views');
            await first.Model.createCollection();
        }

        expect(warnings).to.have.length(1);
        expect(warnings[0]).to.contain(name);
        for (const { Model, old } of rest) {
            expect(await names(Model)).to.not.include(old);
        }
    });
});
