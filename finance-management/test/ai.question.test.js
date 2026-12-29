const { expect } = require('chai');
const moment = require('moment-timezone');
const { buildQuestion, readFilter, checkFilter, readPeriod, hidePrivate } = require('../services/ai/question');

const NOW = moment.tz('2026-05-14T15:00:00', 'Asia/Jakarta');
const CATS = [
    { name: 'food' }, { name: 'gasoline' }, { name: 'vehicle' }, { name: 'stocks', saving: true }, { name: 'gift', income: true }, { name: 'investment', income: true, saving: true },
].map(c => ({ income: false, saving: false, ...c }));
const raw = (over) => ({ measure: 'total', type: 'spending', categories: [], words: [], period: 'this_month', compare: '', ...over });
const read = (over, question = '') => readFilter(JSON.stringify({ can_answer: true, ...raw(over) }), CATS, NOW, question);

describe('services/ai/question', () => {
    it('sends the question, category names and date, without long numbers or addresses', () => {
        const { user } = buildQuestion('How much to sam@example.com or 0812-3456-7890 in the last 3 months of 2025?', CATS, NOW);
        expect(user).to.include('Today: Thursday 2026-05-14').and.include('Categories for spending: 1 food, 2 gasoline, 3 vehicle');
        expect(user).to.include('last 3 months of 2025').and.not.match(/example\.com|0812|7890/);
        expect(user).to.include('Categories for saving: 4 stocks, 6 investment').and.include('Categories for income: 5 gift, 6 investment');
        for (const dates of ['2026-04-01 and 2026-04-10', '12-10-2026', '12.10.2026', '1 10 2026', '2025-2026', 'compare 2025 2026', '2026-10-01 - 2026-10-31']) expect(hidePrivate(dates)).to.equal(dates);
        for (const number of ['1234 5678 9012', '0812.3456.7890', '20261234567']) expect(hidePrivate(number)).to.equal('***');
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
        expect(read({ categories: [4] }).type).to.equal('saving');
        // A gift can be given or received, so the question decides.
        expect(read({ categories: [5] }).type).to.equal('spending');
        expect(read({ categories: [5], type: 'income' }).type).to.equal('income');
        expect(read({ words: ['茶'] }).words).to.deep.equal(['茶']);
        expect(read({ words: [' Netflix ', 'netflix', 5] }).words).to.deep.equal(['netflix']);
    });

    it('decides the period, all categories and split words itself', () => {
        expect(read({ period: '' }).period).to.equal('this_month');
        for (const measure of ['latest', 'average_per_month']) expect(read({ measure, period: '' }).period).to.equal('all');
        expect(read({ measure: 'latest', period: 'this_month' }).period).to.equal('all');
        expect(read({ words: ['cat (kucing)', 'a/b shop'] }).words).to.deep.equal(['cat', 'kucing', 'b shop']);
        expect(read({ words: ['()'] })).to.equal(null);
        const many = Array.from({ length: 12 }, (_, i) => ({ name: `c${i}`, income: false, saving: false }));
        const all = (n) => readFilter(JSON.stringify({ can_answer: true, ...raw({ categories: Array.from({ length: n }, (_, i) => i + 1) }) }), many, NOW, '').categories.length;
        expect([all(12), all(11)]).to.deep.equal([0, 11]);
        expect(buildQuestion('in October', CATS, NOW).user).to.include('October = 2025-10').and.include('May = 2026-05').and.not.include('2025-05');
    });

    it('compares only periods of about the same length, except for averages', () => {
        expect(read({ compare: 'last_month' })).to.include({ compare: 'last_month' });
        expect(read({ period: '2026-04', compare: 'last_month' })).to.include({ period: '2026-04', compare: '' });
        expect(read({ period: '2026-04', compare: '2026-03' })).to.include({ compare: '2026-03' });
        for (const compare of ['all', 'last_3_months', 'last_year']) {
            expect(read({ compare }), compare).to.equal(null);
            expect(read({ compare, measure: 'average_per_month' })).to.include({ compare });
        }
    });

    it('drops a comparison with the current period that nobody asked for', () => {
        const compared = (question) => read({ period: 'last_month', compare: 'this_month' }, question).compare;
        for (const q of ['listrik bulan lalu berapa', 'how much was electricity last month']) expect(compared(q), q).to.equal('');
        for (const q of ['listrik bulan lalu vs bulan ini', 'Did I spend more last month than this month?', 'bulan lalu sama sekarang gedean mana']) expect(compared(q), q).to.equal('this_month');
        expect(read({ compare: 'last_month' }, 'did I spend less than last month?').compare).to.equal('last_month');
    });

    it('refuses rather than answering a wider question', () => {
        for (const over of [{ categories: [99] }, { categories: [1, 4] }, { categories: 'food' }, { words: [''] }, { period: 'soon' }, { compare: 'soon' }, { measure: 'delete' }, { type: 'x' }]) {
            expect(read(over), JSON.stringify(over)).to.equal(null);
        }
        expect(readFilter(JSON.stringify({ can_answer: false }), CATS, NOW, '')).to.equal(null);
        for (const bad of ['Sure!', 'null', '{}']) expect(() => readFilter(bad, CATS, NOW, '')).to.throw();
        expect(checkFilter({ ...raw(), categories: [{ $ne: '' }] }, CATS, NOW)).to.equal(null);
    });

    describe('a question about one plainly named thing', () => {
        const DEFAULTS = require('../categories.json').categories.map(c => ({ name: c.name, income: c.type === 'income', saving: c.group === 'savings' }));
        const own = (...names) => names.map(n => ({ name: n.replace('+', ''), income: n.startsWith('+'), saving: false }));
        const pick = (question, type, chosen, cats = DEFAULTS, words = [], measure = 'total') => readFilter(JSON.stringify({
            can_answer: true, ...raw({ measure, type, words, categories: chosen.map(n => cats.findIndex(c => c.name === n) + 1) }),
        }), cats, NOW, question)?.categories;

        it('adds the category the AI left out', () => {
            for (const q of ['gaji bulan ini udah masuk berapa', 'How much salary did I get in 2025?', 'total pemasukan dari gaji tahun lalu', 'Gajiku berapa?']) expect(pick(q, 'income', []), q).to.deep.equal(['salary']);
            expect(pick('How much did I spend on gifts last month?', 'spending', ['sharing'])).to.deep.equal(['sharing', 'gift']);
            for (const q of ['how much did I pay for gifts', 'habis berapa buat kado bulan lalu', 'gifts I gave this year']) expect(pick(q, 'spending', []), q).to.deep.equal(['gift']);
            expect(pick('gifts I received this year', 'income', [])).to.deep.equal(['gift']);
            for (const q of ['How much did I spend on my motorcycle in December?', 'motor bulan ini habis berapa', "What's my car cost in the last 3 months?"]) expect(pick(q, 'spending', ['vehicle']), q).to.deep.equal(['vehicle', 'gasoline']);
        });

        it('leaves the choice of the AI alone when the question says anything more', () => {
            for (const q of ['income besides salary', 'pemasukan selain gaji', 'pemasukan di luar gaji', 'salary and freelance this year', 'gaji sama bonus', 'did I earn more than my salary', 'income since my last salary', 'all income this year', 'how much did I earn', 'berapa bonus yang aku terima', 'did I spend my salary', 'berapa total gajihan']) expect(pick(q, 'income', []), q).to.deep.equal([]);
            for (const q of ['did I spend my salary', 'how much of my salary did I spend', 'gaji habis berapa', 'gifts I received', 'food and gifts', 'did I spend more than my salary']) expect(pick(q, 'spending', []), q).to.deep.equal([]);
            for (const q of ['my car insurance this year', 'sewa mobil bulan lalu', 'servis motor berapa', 'when did I last pay for my car', 'my motorway tolls', 'scar cream']) expect(pick(q, 'spending', ['vehicle']), q).to.deep.equal(['vehicle']);
            expect(pick('gaji bulan ini berapa', 'income', [], DEFAULTS, ['bank'])).to.deep.equal([]);
            expect(pick('gifts this month', 'saving', ['savings'])).to.deep.equal(['savings']);
            // The AI said spending but chose a savings category: a mix would be refused.
            expect(pick('gifts this month', 'spending', ['savings'])).to.deep.equal(['savings']);
        });

        it('does not widen a choice that already fits', () => {
            expect(pick('berapa gaji 13 tahun ini', 'income', ['gaji 13'], own('+gaji', '+gaji 13'))).to.deep.equal(['gaji 13']);
            expect(pick('gaji 13 udah masuk berapa', 'income', [])).to.deep.equal([]);
            expect(pick('gaji 3 bulan terakhir berapa', 'income', [])).to.deep.equal(['salary']);
            expect(pick('How much salary did I get this month?', 'income', ['gaji'], own('+gaji', '+gaji istri'))).to.deep.equal(['gaji']);
            expect(pick('gajiku bulan ini berapa', 'income', ['kantor'], own('+kantor', '+gaji istri'))).to.deep.equal(['kantor']);
            expect(pick('gifts this month', 'spending', ['kado'], own('kado', 'kado kantor'))).to.deep.equal(['kado']);
            for (const measure of ['latest', 'average_per_purchase', 'biggest']) expect(pick('How much did I last pay for my car?', 'spending', ['vehicle'], DEFAULTS, [], measure), measure).to.deep.equal(['vehicle']);
            expect(pick('How much is my car per month?', 'spending', ['vehicle'], DEFAULTS, [], 'average_per_month')).to.deep.equal(['vehicle', 'gasoline']);
        });

        it('uses the named category when the AI lists every one', () => {
            const income = DEFAULTS.filter(c => c.income).map(c => c.name);
            for (const q of ['gaji bulan ini udah masuk berapa', 'upah yang aku terima bulan lalu berapa']) expect(pick(q, 'income', income), q).to.deep.equal(['salary']);
            expect(pick('total gifts I received in 2025', 'income', income)).to.deep.equal(['gift']);
            for (const q of ['how much did I earn', 'income besides salary', 'gaji sama bonus']) expect(pick(q, 'income', income), q).to.deep.equal(income);
            expect(pick('gaji bulan ini berapa', 'income', income.slice(0, 5))).to.deep.equal(income.slice(0, 5));
            expect(pick('gajiku berapa', 'income', ['kantor', 'gaji istri'], own('+kantor', '+gaji istri'))).to.deep.equal(['kantor', 'gaji istri']);
        });

        it('uses the names this user has', () => {
            expect(pick('salary this month', 'income', [], own('+gaji suami', '+gaji istri', '+thr', 'gaji pembantu'))).to.deep.equal(['gaji suami', 'gaji istri']);
            expect(pick('salary this month', 'income', [], own('+kantor', 'food'))).to.deep.equal([]);
            expect(pick('motor bulan ini berapa', 'spending', ['bensin motor'], own('bensin motor', 'bensin mobil', 'kendaraan', 'gas'))).to.deep.equal(['bensin motor', 'kendaraan']);
            expect(pick('motor bulan ini berapa', 'spending', ['motor'], own('motor', 'bensin'))).to.deep.equal(['motor']);
            expect(pick('gifts this month', 'spending', [], [{ name: 'gift', income: true, saving: true }, ...own('food')])).to.deep.equal([]);
        });
    });
});
