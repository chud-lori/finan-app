// The schemas no longer declare these, and Mongoose never drops an index an older version created.

const logger = require('./logger');
const Allocation = require('../models/allocation.model');
const EmailReport = require('../models/emailReport.model');
const NetWorthSnapshot = require('../models/netWorthSnapshot.model');
const OAuthToken = require('../models/oauthToken.model');
const Project = require('../models/project.model');
const Snapshot = require('../models/snapshot.model');
const Transaction = require('../models/transaction.model');

const DUPLICATES = [
  { Model: Snapshot,         old: 'user_1_yearMonth_-1',   covering: { user: 1, yearMonth: 1 } },
  { Model: NetWorthSnapshot, old: 'user_1_yearMonth_-1',   covering: { user: 1, yearMonth: 1 } },
  { Model: Allocation,       old: 'user_1',                covering: { user: 1, source: 1, sourceKey: 1 } },
  { Model: EmailReport,      old: 'user_1',                covering: { user: 1, yearMonth: 1 } },
  { Model: Project,          old: 'user_1',                covering: { user: 1, name: 1 } },
  { Model: OAuthToken,       old: 'user_1',                covering: { user: 1, clientId: 1, type: 1 } },
  { Model: Transaction,      old: 'user_1_time_-1',        covering: { user: 1, time: -1, _id: -1 } },
  { Model: Transaction,      old: 'user_1_type_1_time_-1', covering: { user: 1, type: 1, time: -1, _id: -1 } },
];

const covers = (index, covering) => JSON.stringify(index.key) === JSON.stringify(covering)
  && !index.partialFilterExpression && !index.sparse && !index.hidden;

const dropDuplicateIndexes = async () => {
  for (const { Model, old, covering } of DUPLICATES) {
    const { collectionName } = Model.collection;
    try {
      // Waits for the declared indexes, so one that is still being built does not count as present.
      await Model.init();
      const indexes = await Model.collection.indexes();
      if (!indexes.some((index) => index.name === old)) continue;
      if (!indexes.some((index) => covers(index, covering))) continue;
      logger.info(`migrate: dropping duplicate index ${old} on ${collectionName}`);
      await Model.collection.dropIndex(old);
    } catch (err) {
      if (err && err.codeName === 'NamespaceNotFound') continue;
      logger.warn(`migrate: ${collectionName} duplicate index check failed: ${err.message}`);
    }
  }
};

module.exports = { dropDuplicateIndexes, DUPLICATES };
