const { expect } = require('chai');
const { matchCategory, EXPENSE_SUBJECTS, INCOME_SUBJECTS } = require('../services/ml/categoryWords');
const { KEYWORD_RULES } = require('../services/ml/keywords');
const { buildCategoryRequest, readCategory } = require('../services/ai/entryCategory');
const { categories } = require('../categories.json');

const DEFAULTS = (type) => categories.filter(c => c.type === type).map(c => c.name);

describe('services/ml/categoryWords', () => {
    it('only uses words from the shared keyword table', () => {
        const known = new Set(Object.values(KEYWORD_RULES).flat());
        const words = [...EXPENSE_SUBJECTS, ...INCOME_SUBJECTS].flatMap(s => s.words);
        expect(words.filter(w => !known.has(w))).to.deep.equal([]);
        expect(new Set(words).size).to.equal(words.length);
    });

    it('gives every subject a default category', () => {
        for (const [type, subjects] of [['expense', EXPENSE_SUBJECTS], ['income', INCOME_SUBJECTS]]) {
            for (const { names } of subjects) expect(names.some(n => DEFAULTS(type).includes(n)), names[0]).to.equal(true);
        }
    });

    it('finds the category in English and Indonesian', () => {
        const cases = {
            lunch: 'food', 'Makan siang kantor': 'food', 'ngopi bareng': 'coffee', 'Netflix': 'entertainment', 'isi bensin': 'gasoline',
            'token listrik': 'electricity', 'rent for May': 'rent/mortgage', 'potong rambut': 'personal care', 'obat batuk': 'health', nabung: 'savings',
        };
        for (const [text, name] of Object.entries(cases)) expect(matchCategory(text, 'expense', DEFAULTS('expense')), text).to.equal(name);
        expect(matchCategory('gaji mei', 'income', DEFAULTS('income'))).to.equal('salary');
        expect(matchCategory('lunch', 'income', DEFAULTS('income'))).to.equal(null);
    });

    it('takes whole words only, and only a category the user has', () => {
        expect(matchCategory('launching party', 'expense', DEFAULTS('expense'))).to.equal(null);
        expect(matchCategory('lunch', 'expense', ['makanan', 'transport'])).to.equal('makanan');
        expect(matchCategory('coffee', 'expense', ['food'])).to.equal(null);
        expect(matchCategory('lunch', 'expense', [])).to.equal(null);
    });
});

describe('services/ai/entryCategory', () => {
    it('sends no number, address or date, whatever the description holds', () => {
        const { user } = buildCategoryRequest('Parcel for sam@example.com 0812-3456-7890 cost 25rb $12.50 12/12 ١٢ iphone 15', 'expense', ['food', 'gift 2026']);
        expect(user.split('BEGIN\n')[1]).to.equal('Parcel for *** *** cost iphone\nEND');
        expect(user).to.include('1 food, 2 gift 2026');
    });

    it('asks nothing when no words are left or there is no category', () => {
        for (const text of ['12', '12.50 25rb', 'a 1', '081234567890']) expect(buildCategoryRequest(text, 'expense', ['food'])).to.equal(null);
        expect(buildCategoryRequest('lunch', 'expense', [])).to.equal(null);
    });

    it('accepts only a number from the list', () => {
        const read = (category) => readCategory(JSON.stringify({ category }), ['food', 'gift']);
        expect(read(2)).to.equal('gift');
        for (const number of [0, 3, -1]) expect(read(number)).to.equal(null);
        for (const wrong of ['food', 1.5, null, undefined]) expect(() => read(wrong)).to.throw('no category');
        expect(() => readCategory('food', ['food'])).to.throw('not JSON');
    });
});
