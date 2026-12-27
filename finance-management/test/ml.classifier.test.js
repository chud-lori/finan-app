const { expect } = require('chai');
const { classify } = require('../services/ml/classifier');

describe('services/ml/classifier substring stage', () => {
    it('does not hand a one-character query a confident group', () => {
        const res = classify('a');
        expect(res.confidence).to.be.below(0.9);
        expect(res.group).to.equal('other');
    });

    it('does not hand a two-character query a confident group', () => {
        expect(classify('ab').confidence).to.be.below(0.9);
        expect(classify('zz').confidence).to.be.below(0.9);
    });

    it('does not answer every terse bank export field with essential', () => {
        // Each of these used to reach 0.9 on whichever group came first in KEYWORD_RULES.
        for (const terse of ['a', 'x', 'ab', 'na', 'tf']) {
            expect(classify(terse).confidence, terse).to.be.below(0.9);
        }
    });

    it('still classifies a full-length description', () => {
        expect(classify('monthly apartment rent')).to.deep.equal({ group: 'essential', confidence: 0.9 });
        expect(classify('Coffee Shop Downtown')).to.deep.equal({ group: 'discretionary', confidence: 0.9 });
        expect(classify('monthly salary')).to.deep.equal({ group: 'income', confidence: 0.9 });
    });

    it('still matches the shortest keywords in the taxonomy', () => {
        expect(classify('hp')).to.deep.equal({ group: 'discretionary', confidence: 1.0 });
        expect(classify('gas')).to.deep.equal({ group: 'essential', confidence: 1.0 });
        expect(classify('bbm')).to.deep.equal({ group: 'essential', confidence: 1.0 });
    });

    it('still finds a three-character keyword inside a longer description', () => {
        expect(classify('bayar gas bulanan')).to.deep.equal({ group: 'essential', confidence: 0.9 });
        expect(classify('gym membership monthly')).to.deep.equal({ group: 'discretionary', confidence: 0.9 });
    });

    it('still reads a four-character truncation as a keyword fragment', () => {
        expect(classify('groc')).to.deep.equal({ group: 'essential', confidence: 0.9 });
    });

    it('matches whole words, not letters inside another word', () => {
        // "haircut" holds "air", "party" holds "art", "methods" holds "eth".
        for (const [name, group] of [['haircut', 'discretionary'], ['party', 'discretionary'], ['methods course', 'essential'], ['Pet-food', 'essential'], ['weekly party', 'discretionary']]) {
            expect(classify(name).group, name).to.equal(group);
        }
        expect(classify('chair').confidence).to.be.below(0.9);
    });

    it('lets the longest matching phrase win', () => {
        expect(classify('art supplies for kids')).to.deep.equal({ group: 'discretionary', confidence: 0.9 });
    });

    it('guesses savings from a look-alike only when it is a close one', () => {
        expect(classify('investmnt').group).to.equal('savings');
        for (const name of ['time off', 'star chart', 'goldfish']) expect(classify(name).group, name).to.not.equal('savings');
    });

    it('gives every default expense category a spending group', () => {
        for (const { name, type, group } of require('../categories.json').categories) {
            if (type === 'expense' && !group) expect(classify(name).group, name).to.be.oneOf(['essential', 'discretionary', 'social']);
        }
    });
});
