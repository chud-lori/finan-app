import { describe, expect, it } from 'vitest';
import { formatCount, formatCurrency } from '../format';
import { CHAPTERS } from './chapters/index';
import { sayAnswer } from './chapters/standout';
import { YEARS, yearRecap } from './fixtures';
import { drawFrame } from './frame';
import { buildStory, describeCoverage, guessOptions } from './story';
import { storyAsText } from './text';
import { describeTimes, percentOf } from './wording';

const format = {
  formatAmount: value => formatCurrency(value, 'USD', 'dot'),
  formatCount: value => formatCount(value, 'USD', 'dot'),
};
const tell = (recap, amounts = true) => buildStory(recap, { ...format, amounts });
const everyYear = Object.entries(YEARS);

// Stands in for the canvas: it keeps the words and gives every letter the same width.
const recorder = () => {
  const words = [];
  const target = { measureText: text => ({ width: text.length * 9 }), fillText: text => words.push(text) };
  const ctx = new Proxy(target, { get: (object, key) => object[key] ?? (() => {}), set: () => true });
  return { ctx, words };
};

const drawnWords = (story, bare) => {
  const { ctx, words } = recorder();
  story.chapters.forEach((_, chapter) => {
    for (let t = 0; t <= 12; t += 0.35) {
      const frame = drawFrame(ctx, story, { chapter, t, drift: t }, { width: 390, height: 693, bare });
      words.push(...frame.marks.flatMap(mark => 'text' in mark ? [mark.text] : []));
    }
  });
  return words.join(' ');
};

const spokenWords = story => [
  ...CHAPTERS.filter(c => story.chapters.includes(c.id)).flatMap(c => c.say(story)),
  ...(story.standout ? [...sayAnswer(story), ...story.options.flatMap(option => sayAnswer(story, option))] : []),
  JSON.stringify(storyAsText(story)),
].join(' ');

describe('sums', () => {
  it.each(everyYear)('%s adds up', (_, recap) => {
    const story = tell(recap);
    const spent = story.months.reduce((sum, m) => sum + m.expense, 0);
    expect(spent).toBe(story.expense);
    expect(story.income - story.expense).toBe(story.kept);
    expect(story.categories.reduce((sum, c) => sum + c.amount, 0) + story.rest).toBeCloseTo(story.expense);
  });
});

describe('which chapters are told', () => {
  const chapters = (name) => tell(YEARS[name]).chapters;

  it('tells everything there is, in order', () => {
    expect(chapters('full')).toEqual(['opening', 'spending', 'standout', 'projects', 'worth', 'goals', 'label', 'closing']);
    expect(chapters('withLastYear')).toEqual(['opening', 'spending', 'standout', 'lastYear', 'label', 'closing']);
  });

  it('leaves out what the year has no data for', () => {
    expect(chapters('plain')).toEqual(['opening', 'spending', 'standout', 'label', 'closing']);
    expect(chapters('noIncome')).toEqual(['opening', 'spending', 'standout', 'projects', 'worth', 'goals', 'closing']);
    expect(chapters('noSpending')).toEqual(['opening', 'worth', 'goals', 'closing']);
    expect(chapters('nothingAtAll')).toEqual(['opening', 'closing']);
  });

  it('skips a chapter that would be empty without its amounts', () => {
    expect(tell(YEARS.noIncome, false).chapters).not.toContain('worth');
    expect(tell(YEARS.full, false).chapters).toContain('worth');
  });

  it('has no story when the endpoint sends none', () => {
    expect(tell(null)).toBeNull();
    expect(tell({ available: false })).toBeNull();
    expect(tell(yearRecap({ story: undefined, available: false }))).toBeNull();
  });
});

describe('the version without amounts', () => {
  it.each(everyYear)('%s shows and says no amount', (_, recap) => {
    const story = tell(recap, false);
    for (const words of [drawnWords(story, true), drawnWords(story, false), spokenWords(story)]) {
      expect(words).not.toMatch(/[$€£¥₹₩₫₱฿]|Rp/);
      expect(words).not.toMatch(/NaN|undefined|null|Infinity/);
      const counts = [story.transactions, ...story.projects.map(p => p.count), ...recap.topCategories.map(c => c.count)].map(format.formatCount);
      const large = (words.match(/\d{1,3}(?:[.,]\d{3})+/g) ?? []).filter(number => !counts.includes(number));
      expect(large).toEqual([]);
    }
  });

  it('throws rather than format an amount', () => {
    expect(() => tell(YEARS.full, false).money(5)).toThrow();
  });

  it('still has something to say', () => {
    const { sections } = storyAsText(tell(YEARS.full, false));
    const lines = sections.flatMap(s => s.lines);
    expect(lines).toContain('28% of what came in stayed with you.');
    expect(lines).toContain('Lisbon trip: 91% of its budget, in 23 transactions.');
    expect(lines).toContain('Your net worth grew by 27%.');
    expect(lines).toContain('New laptop: 64% set aside.');
  });

  it('leaves out a share of an income that is not there', () => {
    expect(spokenWords(tell(YEARS.noIncome, false))).not.toMatch(/came in/);
  });
});

describe('the words', () => {
  it.each(everyYear)('%s reads without gaps', (_, recap) => {
    const words = `${drawnWords(tell(recap), false)} ${spokenWords(tell(recap))}`;
    expect(words).not.toMatch(/NaN|undefined|null|Infinity/);
  });

  it('never closes a year that is still running', () => {
    expect(spokenWords(tell(YEARS.soFar))).toContain('That is your 2026 so far.');
    expect(spokenWords(tell(YEARS.soFar))).not.toContain('That was');
    expect(spokenWords(tell(YEARS.full))).toContain('That was your 2026.');
  });

  it('counts the months there are', () => {
    expect(tell(YEARS.soFar).label.facts[0]).toBe('10 of 11 months ended with money left.');
    expect(spokenWords(tell(YEARS.soFar))).toContain('in the same months of 2025');
    expect(spokenWords(tell(YEARS.threeMonths))).toContain('You recorded 1 transaction, February, May, September.');
  });

  it('tells a debt as it is', () => {
    expect(spokenWords(tell(YEARS.noIncome))).toContain('Your net worth went from -$2,400 to -$900.');
  });

  it('says how a guess went', () => {
    const story = tell(YEARS.full);
    expect(sayAnswer(story, 2)).toContain('You knew.');
    expect(sayAnswer(story, 5)).toContain('You picked June, $4,650.');
    expect(sayAnswer(story)).toEqual(['It was March, $9,050.', 'About twice a usual month.', '$4,706 of it was travel.']);
  });
});

describe('sentences that must stay true', () => {
  it('dates the net worth by the last month covered, not today', () => {
    expect(spokenWords(tell(YEARS.soFar))).toContain('Net worth by November: $107,000.');
  });

  it('leaves a net worth that ran into debt out of the version without amounts', () => {
    expect(tell(YEARS.intoDebt).chapters).toContain('worth');
    expect(spokenWords(tell(YEARS.intoDebt, false))).not.toMatch(/net worth (in|by|grew|fell|went)/i);
  });

  it('reads out a project above its budget as one sentence', () => {
    expect(spokenWords(tell(YEARS.soFar))).toContain('Lisbon trip: $5,900 spent, with a $5,500 budget, in 23 transactions.');
  });

  it('does not turn rounding into spending', () => {
    const two = [['rent', 0.6, 4], ['food', 0.3995, 9]];
    const recap = yearRecap({ income: 600, spending: [600, 600, 600, 600], categories: two });
    expect(recap.story.otherSpending).toBe(1);
    expect(tell(recap).rest).toBe(0);
    expect(tell(yearRecap({ income: 600, spending: [600, 600, 600, 600], categories: [['rent', 0.6, 4], ['food', 0.3, 9]] })).rest).toBe(240);
  });
});

describe('small rules', () => {
  it('rounds a share without claiming all or nothing', () => {
    expect(percentOf(1, 400)).toBe('under 1%');
    expect(percentOf(999, 1000)).toBe('99%');
    expect(percentOf(3, 2)).toBe('150%');
    expect(percentOf(0, 2)).toBe('0%');
    expect(percentOf(3, 0)).toBeNull();
  });

  it('names a multiple only when there is one worth naming', () => {
    expect(describeTimes(1.2)).toBeNull();
    expect(describeTimes(null)).toBeNull();
    expect(describeTimes(2.1)).toBe('about twice');
    expect(describeTimes(3.44)).toBe('3.4 times');
  });

  it('offers three months in order, the answer among them', () => {
    expect(guessOptions([5, 1, 9, 2, 3, 8, 1, 1, 1, 7, 1, 1], 2)).toEqual([2, 5, 9]);
    expect(guessOptions([5, 6, 9], 2)).toEqual([0, 1, 2]);
    expect(guessOptions([5, 9], 1)).toHaveLength(2);
  });

  it('keeps gaps in the covered months visible', () => {
    expect(describeCoverage(['2026-01', '2026-02', '2026-03', '2026-05'])).toBe('January to March, May');
  });
});
