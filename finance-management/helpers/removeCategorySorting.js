const mongoose = require('mongoose');

// AI sorting is gone. Its groups hold users' descriptions, and account deletion no longer reaches them.
const removeCategorySorting = async () => {
    const { db } = mongoose.connection;
    if ((await db.listCollections({ name: 'categorybreakdowns' }).toArray()).length) await db.dropCollection('categorybreakdowns');
    await db.collection('preferences').updateMany({ aiEnabled: { $exists: true } }, { $unset: { aiEnabled: '' } });
};

module.exports = { removeCategorySorting };
