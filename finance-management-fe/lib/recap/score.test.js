import { describe, expect, it } from 'vitest';
import { CHAPTERS, lengthOf } from './chapters/index';
import { chapterAt, scoreFor, storyLength } from './score';

const all = CHAPTERS.map(c => c.id);

describe('the score', () => {
  it('starts every note inside its own chapter and in order', () => {
    scoreFor(all).forEach((events, i) => {
      const times = events.map(e => e.t);
      expect(Math.min(...times)).toBeGreaterThanOrEqual(0);
      expect(Math.max(...times)).toBeLessThanOrEqual(lengthOf(all[i]));
      expect(times).toEqual([...times].sort((a, b) => a - b));
    });
  });

  it('keeps the beat: every kick falls on a whole second', () => {
    const kicks = scoreFor(all).flat().filter(e => e.voice === 'kick');
    expect(kicks.length).toBeGreaterThan(20);
    expect(kicks.every(e => Number.isInteger(e.t))).toBe(true);
  });

  it('lasts as long as the picture', () => {
    expect(storyLength(['opening', 'spending'])).toBe(20);
    expect(chapterAt(['opening', 'spending', 'closing'], 7.9)).toMatchObject({ chapter: 0 });
    expect(chapterAt(['opening', 'spending', 'closing'], 8)).toEqual({ chapter: 1, t: 0 });
    expect(chapterAt(['opening', 'spending', 'closing'], 999)).toEqual({ chapter: 2, t: lengthOf('closing') });
  });
});
