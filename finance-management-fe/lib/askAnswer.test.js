import { describe, it, expect } from 'vitest';
import { answerSentence, canRemoveChip, describeComparison, formatPeriod, oneOffSentence, partialNote, periodOptions, searchedSentence } from './askAnswer';
import { formatCurrency } from './format';

const usd = (amount) => formatCurrency(amount, 'USD');
const OCTOBER = { from: '2026-10-01', to: '2026-10-31' };
const SEPTEMBER = { from: '2026-09-01', to: '2026-09-30' };
const ENTRY = { _id: 'e1', description: 'Full tank', category: 'gasoline', amount: 45, time: '2026-10-12T12:00:00' };

const answer = ({ filter, ...over } = {}) => ({
  filter: { measure: 'total', type: 'spending', categories: ['gasoline', 'vehicle'], words: [], period: '2026-10', compare: '', ...filter },
  period: OCTOBER, value: 420, total: 420, count: 6,
  categories: [{ name: 'vehicle', total: 300, count: 1 }, { name: 'gasoline', total: 120, count: 5 }],
  entries: [ENTRY], compare: null, ...over,
});
const sentence = (filter, over) => answerSentence(answer({ filter, ...over }), usd);

describe('answerSentence', () => {
  it.each([
    [{}, 'You spent $420 on gasoline and vehicle.'],
    [{ categories: [] }, 'You spent $420.'],
    [{ categories: ['food', 'coffee', 'snacks', 'fruit'] }, 'You spent $420 on 4 categories.'],
    [{ categories: [], words: ['taxi', 'cab'] }, 'You spent $420, counting only entries that mention "taxi" or "cab".'],
    [{ type: 'saving', categories: [] }, 'You put $420 into savings.'],
    [{ type: 'saving', categories: ['stocks'] }, 'You put $420 into stocks.'],
    [{ type: 'income', categories: ['salary'] }, 'You received $420 from salary.'],
    [{ measure: 'biggest' }, 'Full tank on 12 Oct 2026 was your biggest expense for gasoline and vehicle: $420.'],
    [{ measure: 'latest' }, '12 Oct 2026 was the last time you spent money on gasoline and vehicle: Full tank, $420.'],
    [{ measure: 'top_category', categories: [] }, 'You spent the most on vehicle: $420.'],
    [{ measure: 'average_per_month' }, 'On average, you spent $420 a month on gasoline and vehicle.'],
    [{ measure: 'average_per_purchase' }, 'On average, you spent $420 each time on gasoline and vehicle.'],
  ])('%j', (filter, expected) => expect(sentence(filter)).toBe(expected));

  it('counts entries without a currency', () => {
    expect(sentence({ measure: 'count' }, { value: 6 })).toBe('You have 6 spending entries for gasoline and vehicle.');
    expect(sentence({ measure: 'count', categories: [] }, { value: 1 })).toBe('You have 1 spending entry.');
  });

  it('uses the category when an entry has no description', () => {
    expect(sentence({ measure: 'biggest', categories: [] }, { entries: [{ ...ENTRY, description: '' }] })).toBe('Gasoline on 12 Oct 2026 was your biggest expense: $420.');
  });

  it('does not single out one of several equal payments', () => {
    expect(sentence({ measure: 'biggest', categories: [] }, { times: 9 })).toBe('Full tank was your biggest expense: $420 each time, 9 times.');
    expect(sentence({ measure: 'biggest', categories: [], type: 'income' }, { times: 1 })).toBe('Full tank on 12 Oct 2026 was your biggest income: $420.');
    expect(oneOffSentence(answer({ times: 9, oneOff: ENTRY }), usd)).toBe('Biggest one that does not repeat: Full tank on 12 Oct 2026, $45.');
    expect(oneOffSentence(answer(), usd)).toBe(null);
  });

  it('says where it looked when there is nothing', () => {
    const none = answer({ value: null, total: 0, count: 0, categories: [], entries: [], filter: { measure: 'biggest', words: ['tyres'] } });
    expect(answerSentence(none, usd)).toBe('Nothing found.');
    expect(searchedSentence(none)).toBe('Looked at gasoline and vehicle from 1 Oct 2026 to 31 Oct 2026, for entries that mention "tyres".');
    expect(searchedSentence(answer({ filter: { categories: [] } }))).toBe('Looked at all spending from 1 Oct 2026 to 31 Oct 2026.');
  });
});

describe('describeComparison', () => {
  const compare = { period: SEPTEMBER, value: 380.5, total: 380.5, count: 8 };

  it('gives both amounts with their dates and the difference in money', () => {
    expect(describeComparison(answer({ compare }), usd)).toEqual({
      title: 'Compared',
      rows: [
        { dates: '1 Oct 2026 to 31 Oct 2026', amount: 420, text: '$420' },
        { dates: '1 Sept 2026 to 30 Sept 2026', amount: 380.5, text: '$380.50' },
      ],
      difference: '$39.50 more than 1 Sept 2026 to 30 Sept 2026.',
    });
  });

  it('gives no difference when one side is empty', () => {
    const result = describeComparison(answer({ compare: { ...compare, value: null, total: 0, count: 0 } }), usd);
    expect(result.rows[1].text).toBe('Nothing found');
    expect(result.difference).toBe(null);
  });

  it('compares counts as counts, and equal amounts as the same', () => {
    expect(describeComparison(answer({ filter: { measure: 'count' }, value: 6, compare: { ...compare, value: 8 } }), usd).difference).toBe('2 entries fewer than 1 Sept 2026 to 30 Sept 2026.');
    expect(describeComparison(answer({ compare: { ...compare, value: 420 } }), usd).difference).toBe('The same in both periods.');
  });

  it('compares totals when the two values can be about different things', () => {
    const result = describeComparison(answer({ filter: { measure: 'top_category' }, value: 300, compare: { ...compare, value: 200 } }), usd);
    expect(result.title).toBe('Totals compared');
    expect(result.rows.map(r => r.amount)).toEqual([420, 380.5]);
  });

  it('is null without a comparison', () => expect(describeComparison(answer(), usd)).toBe(null));
});

describe('the parts around the answer', () => {
  it('writes one day once', () => expect(formatPeriod({ from: '2026-10-01', to: '2026-10-01' })).toBe('1 Oct 2026'));

  it('says when only some entries were sent', () => {
    expect(partialNote(answer({ count: 1 }))).toBe(null);
    expect(partialNote(answer({ count: 80 }))).toBe('These are the 1 biggest of 80 entries.');
    expect(partialNote(answer({ count: 80, filter: { measure: 'latest' } }))).toBe('These are the 1 newest of 80 entries.');
  });

  it('adds the current period only when it is not in the list', () => {
    expect(periodOptions('this_month').map(o => o.label)).toEqual(['This month', 'Last month', 'Last 3 months', 'Last 12 months', 'This year', 'All']);
    const first = (period) => periodOptions(period)[0].label;
    expect(first('last_7_days')).toBe('Last 7 days');
    expect(first('2025')).toBe('2025');
    expect(first('2026-10')).toBe('October 2026');
    expect(first('2026-10-01..2026-10-05')).toBe('1 Oct 2026 to 5 Oct 2026');
  });

  it('keeps the last chip', () => {
    expect(canRemoveChip({ categories: ['food'], words: [] })).toBe(false);
    expect(canRemoveChip({ categories: ['food'], words: ['pizza'] })).toBe(true);
  });
});
