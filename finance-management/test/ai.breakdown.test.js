const { expect } = require('chai');
const { buildBreakdown, buildRequest, readAnswer, maskText, cleanGroupName, textKey } = require('../services/ai/breakdown');

describe('services/ai/breakdown', () => {
    it('hides numbers and addresses that identify someone, and keeps small ones', () => {
        expect(maskText('transfer to 1234 5678 9012')).to.equal('transfer to ***');
        expect(maskText('call +62 812-3456-7890')).to.equal('call ***');
        expect(maskText('for sam@example.com lunch')).to.equal('for *** lunch');
        expect(maskText('2 coffees, room 101')).to.equal('2 coffees, room 101');
    });

    it('sends descriptions and never an amount', () => {
        const { unsorted } = buildBreakdown([{ description: 'Latte', amount: 987.65 }], []);
        const request = buildRequest('food', unsorted.entries.map(e => e.text), ['Coffee']);
        expect(request.user).to.include('1. Latte').and.include('Names in use: Coffee');
        expect(JSON.stringify(request)).to.not.include('987');
    });

    it('adds up every entry exactly once, sorted or not', () => {
        const entries = [
            { description: 'Latte', amount: 4.1 }, { description: ' latte ', amount: 4.2 },
            { description: 'Bread', amount: 3 }, { description: 'Mystery', amount: 50 },
        ];
        const result = buildBreakdown(entries, [{ key: 'latte', group: 'Coffee' }, { key: 'bread', group: 'Groceries' }, { key: 'gone', group: 'Old' }]);
        expect(result.total).to.equal(61.3);
        expect(result.count).to.equal(4);
        expect(result.groups.map(g => [g.name, g.total, g.count])).to.deep.equal([['Coffee', 8.3, 2], ['Groceries', 3, 1]]);
        expect(result.unsorted).to.deep.include({ total: 50, count: 1 });
    });

    it('takes only numbers it asked about, each one once, and cleans the names', () => {
        const keys = ['latte', 'bread', 'bus'];
        const answer = { groups: [
            { name: '<b>coffee</b>', items: [1, 1, 9, 0, -1, 1.5, '2'] }, { name: 'GROCERIES', items: [2, 1] },
            { name: '***', items: [3] }, null, { name: 'No list' },
        ] };
        expect(readAnswer(JSON.stringify(answer), keys, ['Groceries'])).to.deep.equal([
            { key: 'latte', group: 'B coffee /b' }, { key: 'bread', group: 'Groceries' },
        ]);
        for (const bad of ['Sure!', '{}', '{"groups":[]}', 'null']) expect(() => readAnswer(bad, keys)).to.throw();
    });

    it('keeps names and keys short', () => {
        expect(cleanGroupName('x'.repeat(99))).to.have.length(30);
        expect(cleanGroupName({})).to.equal('');
        expect(textKey('  Two   Words ')).to.equal('two words');
        expect(textKey('y'.repeat(500))).to.have.length(80);
    });
});
