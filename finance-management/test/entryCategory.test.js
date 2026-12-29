const { expect } = require('chai');
const { matchCategory, EXPENSE_SUBJECTS, INCOME_SUBJECTS } = require('../services/ml/categoryWords');
const { KEYWORD_RULES } = require('../services/ml/keywords');
const { buildCategoryRequest, readCategory } = require('../services/ai/entryCategory');
const { categories } = require('../categories.json');

const own = (...names) => names.map(name => ({ name, saving: false }));
const DEFAULTS = (type) => categories.filter(c => c.type === type).map(c => ({ name: c.name, saving: c.group === 'savings' }));

describe('services/ml/categoryWords', () => {
    it('only uses words from the shared keyword table', () => {
        const known = new Set(Object.values(KEYWORD_RULES).flat());
        const words = [...EXPENSE_SUBJECTS, ...INCOME_SUBJECTS].flatMap(s => s.words);
        expect(words.filter(w => !known.has(w))).to.deep.equal([]);
        expect(new Set(words).size).to.equal(words.length);
    });

    it('gives every subject a default category', () => {
        for (const [type, subjects] of [['expense', EXPENSE_SUBJECTS], ['income', INCOME_SUBJECTS]]) {
            for (const { names } of subjects) expect(names.some(n => DEFAULTS(type).some(c => c.name === n)), names[0]).to.equal(true);
        }
    });

    it('finds the category in English and Indonesian', () => {
        const cases = {
            lunch: 'food', 'Makan siang di kantor': 'food', 'ngopi bareng Sam': 'coffee', Netflix: 'entertainment', 'isi bensin': 'gasoline', 'beli obat': 'health',
            'token listrik': 'electricity', 'rent for May': 'rent/mortgage', 'potong rambut': 'personal care', nabung: 'savings', saham: 'stocks', 'book': 'book', 'Pets': 'pets',
        };
        for (const [text, name] of Object.entries(cases)) expect(matchCategory(text, 'expense', DEFAULTS('expense')), text).to.equal(name);
        expect(matchCategory('gaji', 'income', DEFAULTS('income'))).to.equal('salary');
        expect(matchCategory('lunch', 'income', DEFAULTS('income'))).to.equal(null);
    });

    it('picks nothing when the words are about something else', () => {
        for (const text of ['stock ayam', 'rent car', 'rent a movie', 'coffee table', 'book flight', 'launching party', 'lunch and parking', 'savings for a car', 'stocks for soup', '']) {
            expect(matchCategory(text, 'expense', DEFAULTS('expense')), text).to.equal(null);
        }
    });

    it('only picks a category the user has', () => {
        expect(matchCategory('lunch', 'expense', own('makanan', 'transport'))).to.equal('makanan');
        expect(matchCategory('coffee', 'expense', own('food'))).to.equal(null);
        expect(matchCategory('buy toys for Kim', 'expense', own('toys'))).to.equal('toys');
        expect(matchCategory('lunch', 'expense', [])).to.equal(null);
    });
});

describe('services/ai/entryCategory', () => {
    it('sends no number, address or date, whatever the description holds', () => {
        const { user } = buildCategoryRequest('Parcel for sam@example.com 0812-3456-7890 cost 25rb $12.50 12/12 ١٢ iphone 15', 'expense', ['food', 'gift 2026']);
        expect(user.split('BEGIN\n')[1]).to.equal('Parcel for *** cost iphone\nEND');
        expect(user).to.include('1 food, 2 gift 2026');
    });

    it('sends no amount or number written in words, and no address with spaces', () => {
        const text = (description) => buildCategoryRequest(description, 'expense', ['food'])?.user.split('BEGIN\n')[1].replace('\nEND', '');
        expect(text('mainan kayu lima ratus ribu')).to.equal('mainan kayu');
        expect(text('wooden toys twelve dollars fifty cents')).to.equal('wooden toys');
        expect(text('mainan limaratus ribuan rupiah')).to.equal('mainan');
        expect(text('toys Twenty-five bucks')).to.equal('toys -');
        expect(text('call zero eight one two three four five six')).to.equal('call');
        expect(text('parcel for sam @ example . com today')).to.not.match(/sam|example|com/);
        expect(text('phone case for someone')).to.equal('phone case for someone');
        expect(text('lima ratus ribu')).to.equal(undefined);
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
