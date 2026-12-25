// @ts-check
import { chapterById, lengthOf } from './chapters/index';

/** @typedef {import('./types').SoundEvent} SoundEvent */

/** @type {Record<string, { pad: number[], bass: number }>} */
export const CHORDS = {
  F: { pad: [220, 261.63, 329.63], bass: 87.31 },
  Am: { pad: [196, 261.63, 329.63], bass: 110 },
  Dm: { pad: [174.61, 220, 261.63], bass: 73.42 },
  Bb: { pad: [174.61, 220, 293.66], bass: 116.54 },
  C: { pad: [196, 261.63, 349.23], bass: 65.41 },
};

const LOOP = ['F', 'Am', 'Dm', 'Bb'];
const BAR = 2;

// A bar is written as letters: d pad, b bass, p pluck, k kick, s shaker, o octave, R riser, V reveal.
/** @param {string} bar @param {number} at @param {string} loopChord @param {number} cut @returns {SoundEvent[]} */
const playBar = (bar, at, loopChord, cut) => {
  if (bar === 'R') {
    return [{ t: at, voice: 'pad', chord: 'C', length: 1.5, cut: 700 }, { t: at, voice: 'riser' }];
  }
  const reveal = bar === 'V';
  const layers = reveal ? 'dbpkso' : bar;
  const chord = reveal ? 'F' : loopChord;
  const { pad, bass } = CHORDS[chord];
  /** @type {SoundEvent[]} */
  const events = [{ t: at, voice: 'pad', chord, length: BAR, cut: reveal ? 3000 : cut }];
  if (reveal) events.push({ t: at, voice: 'reveal' });
  if (layers.includes('b')) {
    events.push({ t: at, voice: 'bass', pitch: bass, length: 0.7 }, { t: at + 1.25, voice: 'bass', pitch: bass, length: 0.5 });
  }
  for (let i = 0; i < 8; i++) {
    const t = at + i * 0.25;
    if (layers.includes('p')) {
      const pitch = pad[[0, 1, 2, 1][i % 4]] * 2;
      const loud = (0.8 + (0.2 * ((i * 7) % 5)) / 4) * (i % 2 ? 0.6 : 1);
      events.push({ t, voice: 'pluck', pitch, loud });
      if (layers.includes('o')) events.push({ t, voice: 'pluck', pitch: pitch * 2, loud: loud * 0.35 });
    }
    if (layers.includes('k') && i % 4 === 0) events.push({ t, voice: 'kick' });
    if (layers.includes('s') && i % 2) events.push({ t, voice: 'shake' });
  }
  return events;
};

/** @param {{ sound: string, at: number, length?: number }} effect @returns {SoundEvent[]} */
const playEffect = ({ sound, at, length = 0 }) => {
  if (sound === 'tick') {
    // Ticks slow down like a counter settling on its number.
    return Array.from({ length: 12 }, (_, i) => ({
      t: at + length * (1 - (1 - (i + 1) / 12) ** (1 / 3)), voice: 'tick', step: i + 1,
    }));
  }
  if (sound === 'clock') return Array.from({ length: 4 }, (_, i) => ({ t: at + i * 0.5, voice: 'clock', step: i }));
  return [{ t: at, voice: sound, step: 3 }];
};

// The music of every chapter, each timed from its own start.
/** @param {string[]} chapters @returns {SoundEvent[][]} */
export const scoreFor = (chapters) => {
  let bars = 0;
  return chapters.map((id, i) => {
    const chapter = chapterById(id);
    const events = chapter.bars.flatMap((bar, b) => playBar(bar, b * BAR, LOOP[(bars + b) % LOOP.length], chapter.cut));
    bars += chapter.bars.length;
    return [
      ...(i ? [{ t: 0, voice: 'swish' }] : []),
      ...events,
      ...(chapter.effects ?? []).flatMap(playEffect),
    ].sort((a, b) => a.t - b.t);
  });
};

/** @param {string[]} chapters */
export const storyLength = (chapters) => chapters.reduce((sum, id) => sum + lengthOf(id), 0);

// Which chapter plays at a time counted from the start of the story.
/** @param {string[]} chapters @param {number} time */
export const chapterAt = (chapters, time) => {
  let start = 0;
  for (let chapter = 0; chapter < chapters.length; chapter++) {
    const length = lengthOf(chapters[chapter]);
    if (time < start + length || chapter === chapters.length - 1) return { chapter, t: Math.min(time - start, length) };
    start += length;
  }
  return { chapter: 0, t: 0 };
};
