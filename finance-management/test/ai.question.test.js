const { expect } = require('chai');
const moment = require('moment-timezone');
const { buildQuestion, readFilter, checkFilter, readPeriod, hidePrivate } = require('../services/ai/question');

const NOW = moment.tz('2026-05-14T15:00:00', 'Asia/Jakarta');
const CATS = [
    { name: 'food', type: 'spending' }, { name: 'gasoline', type: 'spending' }, { name: 'vehicle', type: 'spending' },
    { name: 'stocks', type: 'saving' }, { name: 'salary', type: 'income' },
];
const raw = (over) => ({ measure: 'total', type: 'spending', categories: [], words: [], period: 'this_month', compare: '', ...over });
const read = (over) => readFilter(JSON.stringify({ can_answer: true, ...raw(over) }), CATS, NOW);

describe('services/ai/question', () => {
    it('sends the question, category names and date, without long numbers or addresses', () => {
        const { user } = buildQuestion('How much to sam@example.com or 0812-3456-7890 in the last 3 months of 2025?', CATS, NOW);
        expect(user).to.include('Today: Thursday 2026-05-14').and.include('Categories for spending: 1 food, 2 gasoline, 3 vehicle');
        expect(user).to.include('last 3 months of 2025').and.not.match(/example\.com|0812|7890/);
        expect(hidePrivate('between 2026-04-01 and 2026-04-10')).to.equal('between 2026-04-01 and 2026-04-10');
    });

    it('reads every kind of period in the zone of the user', () => {
        const dates = (text) => { const r = readPeriod(text, NOW); return r && `${r.from.format('YYYY-MM-DD')} ${r.to.format('YYYY-MM-DD')}`; };
        expect(dates('today')).to.equal('2026-05-14 2026-05-14');
        expect(dates('last_week')).to.equal('2026-05-04 2026-05-10');
        expect(dates('last_month')).to.equal('2026-04-01 2026-04-30');
        expect(dates('last_3_months')).to.equal('2026-02-15 2026-05-14');
        expect(dates('last_30_days')).to.equal('2026-04-15 2026-05-14');
        expect(dates('2025')).to.equal('2025-01-01 2025-12-31');
        expect(dates('2026-02')).to.equal('2026-02-01 2026-02-28');
        expect(dates('2026-04-01..2026-04-10')).to.equal('2026-04-01 2026-04-10');
        for (const bad of ['', 'soon', 'last_0_days', '2026-13', '2026-02-30', '2026-04-10..2026-04-01', 'a..b..c', null, {}]) expect(readPeriod(bad, NOW), String(bad)).to.equal(null);
        expect(readPeriod('today', NOW).from.toISOString()).to.equal('2026-05-13T17:00:00.000Z');
    });

    it('turns the numbers of the AI into category names', () => {
        expect(read({ categories: [2, 3], period: 'last_3_months' })).to.deep.equal(raw({ categories: ['gasoline', 'vehicle'], period: 'last_3_months' }));
        // The type follows the categories.
        expect(read({ categories: [4] }).type).to.equal('saving');
        expect(read({ words: [' Netflix ', 'netflix', 5] }).words).to.deep.equal(['netflix']);
    });

    it('refuses rather than answering a wider question', () => {
        for (const over of [{ categories: [99] }, { categories: [1, 4] }, { categories: 'food' }, { words: [''] }, { period: 'soon' }, { compare: 'soon' }, { measure: 'delete' }, { type: 'x' }]) {
            expect(read(over), JSON.stringify(over)).to.equal(null);
        }
        expect(readFilter(JSON.stringify({ can_answer: false }), CATS, NOW)).to.equal(null);
        for (const bad of ['Sure!', 'null', '{}']) expect(() => readFilter(bad, CATS, NOW)).to.throw();
        expect(checkFilter({ ...raw(), categories: [{ $ne: '' }] }, CATS, NOW)).to.equal(null);
    });
});
