const { expect } = require('chai');
const logger = require('../helpers/logger');
const { classifyCategories } = require('../helpers/categoryClassifier');
const Category = require('../models/category.model');
const mongoose = require('mongoose');

describe('helpers/categoryClassifier — override lookup', () => {
    let warnings;
    let originalWarn;

    beforeEach(() => {
        warnings = [];
        originalWarn = logger.warn;
        logger.warn = (...args) => { warnings.push(args); };
    });

    afterEach(() => {
        logger.warn = originalWarn;
    });

    it('logs and still classifies when the override lookup fails', async () => {
        // An uncastable user id makes the Category query reject, which the caller cannot otherwise see.
        const result = await classifyCategories(['coffee shop'], 'not-an-object-id');

        expect(result).to.have.property('coffee shop');
        expect(warnings).to.have.length(1);
        expect(warnings[0][0]).to.include('Category override lookup failed');
        expect(warnings[0][0]).to.include('not-an-object-id');
    });

    it('applies a user choice to whole words only', async () => {
        const user = new mongoose.Types.ObjectId();
        await Category.create({ user, name: 'car', type: 'expense', group: 'savings', groupOverridden: true });
        const result = await classifyCategories(['car wash', 'personal care'], user);
        expect(result['car wash'].group).to.equal('savings');
        expect(result['personal care'].group).to.equal('essential');
    });

    it('does not log the category names it was asked to classify', async () => {
        await classifyCategories(['bonus from side gig'], 'not-an-object-id');

        expect(JSON.stringify(warnings)).to.not.include('bonus from side gig');
    });
});
