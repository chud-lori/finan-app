const { expect } = require('chai');
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');

const MODELS = path.join(__dirname, '../models');
fs.readdirSync(MODELS).forEach(file => require(path.join(MODELS, file)));

describe('Model indexes', () => {
    it('has no index whose fields another index of the same collection already starts with', () => {
        const repeated = [];
        for (const model of Object.values(mongoose.models)) {
            const indexes = model.schema.indexes().map(([keys, options]) => ({ keys: Object.keys(keys), options }));
            indexes.forEach((a, i) => {
                if (a.options.unique || a.options.expireAfterSeconds !== undefined) return;
                const covered = indexes.some((b, j) => i !== j && a.keys.every((key, n) => b.keys[n] === key));
                if (covered) repeated.push(`${model.collection.name}: ${a.keys.join(', ')}`);
            });
        }
        expect(repeated).to.deep.equal([]);
    });
});
