import { describe, expect, it } from 'vitest';
import { lengthOf } from './chapters/index';
import { YEARS } from './fixtures';
import { createPlayback } from './playback';
import { buildStory } from './story';

const story = buildStory(YEARS.plain, { formatAmount: String, formatCount: String });
const run = (playback, seconds) => { for (let i = 0; i < seconds * 50; i++) playback.tick(0.02); };
const at = playback => story.chapters[playback.moment.chapter];

describe('playback', () => {
  it('plays on by itself and waits at the question', () => {
    const playback = createPlayback(story);
    run(playback, 8.1);
    expect(at(playback)).toBe('spending');
    run(playback, 60);
    expect(at(playback)).toBe('standout');
    expect(playback.holding()).toBe(true);
  });

  it('answers on the next beat after a guess', () => {
    const playback = createPlayback(story);
    run(playback, 30);
    expect(playback.choose(0)).toBe(true);
    expect(playback.choose(1)).toBe(false);
    run(playback, 0.6);
    expect(playback.moment.pick).toBe(story.options[0]);
    run(playback, 40);
    expect(playback.finished()).toBe(true);
  });

  it('skips forward and lands on the finished chapter when going back', () => {
    const playback = createPlayback(story);
    playback.go(1);
    run(playback, 0.5);
    expect(at(playback)).toBe('spending');
    playback.go(-1);
    run(playback, 1);
    expect(at(playback)).toBe('opening');
    expect(playback.moment.t).toBe(lengthOf('opening'));
    run(playback, 5);
    expect(at(playback)).toBe('opening');
  });

  it('skipping the question answers it without a guess', () => {
    const playback = createPlayback(story);
    run(playback, 30);
    playback.go(1);
    run(playback, 1);
    expect(at(playback)).toBe('label');
    expect(playback.moment.pick).toBeUndefined();
  });

  it('stands still while paused', () => {
    const playback = createPlayback(story);
    run(playback, 1);
    playback.pause(true);
    const { t } = playback.moment;
    run(playback, 5);
    expect(playback.moment.t).toBe(t);
  });

  it('shows finished chapters and moves only when asked under reduced motion', () => {
    const playback = createPlayback(story, { still: true });
    expect(playback.moment.t).toBe(lengthOf('opening'));
    run(playback, 30);
    expect(at(playback)).toBe('opening');
    playback.go(1);
    playback.go(1);
    expect(playback.open()).toBe(true);
    playback.choose(1);
    expect(playback.moment.t).toBe(lengthOf('standout'));
  });
});
