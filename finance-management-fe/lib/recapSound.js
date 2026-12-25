// @ts-check
import { scoreFor } from './recap/score';
import { createDesk, play } from './recap/synth';

/** @typedef {import('./recap/types').Story} Story */

const AHEAD = 0.12;
const BAR = 2;

// Plays the score beside the story. It has its own clock, because the music goes on while a question waits.
/** @param {Story} story */
export const createSound = (story) => {
  const score = scoreFor(story.chapters);
  /** @type {AudioContext|null} */
  let ctx = null;
  /** @type {ReturnType<typeof createDesk>|null} */
  let desk = null;
  /** @type {GainNode|null} */
  let gate = null;
  /** @type {GainNode|null} */
  let channel = null;
  let muted = false;
  let chapter = 0;
  let time = 0;
  let next = 0;

  const running = () => ctx?.state === 'running';

  /** @param {number} to */
  const seek = (to) => {
    time = to;
    const index = score[chapter].findIndex(event => event.t >= to - 1e-6);
    next = index < 0 ? score[chapter].length : index;
  };

  // Each chapter plays on its own channel, so notes already planned for the old one fade out at once.
  const openChannel = () => {
    if (!ctx || !desk || !gate) return;
    channel?.gain.setTargetAtTime(0, ctx.currentTime, 0.03);
    channel = new GainNode(ctx);
    channel.connect(gate);
    desk = { ...desk, input: channel };
  };

  return {
    /** Must be called from a tap. */
    start: () => {
      if (!ctx) {
        if (!window.AudioContext) return;
        ctx = new AudioContext({ latencyHint: 'playback' });
        desk = createDesk(ctx);
        gate = new GainNode(ctx, { gain: muted ? 0 : 1 });
        gate.connect(desk.output);
      }
      ctx.resume();
    },
    enter: (/** @type {number} */ to, /** @type {number} */ from) => {
      chapter = to;
      openChannel();
      seek(from);
    },
    /** `holding` repeats the last bar until the question is answered, `limit` keeps the answer's notes back. */
    advance: (/** @type {number} */ seconds, /** @type {{ holding: boolean, limit: number }} */ { holding, limit }) => {
      time += seconds;
      if (holding && time >= limit) seek(time - BAR);
      const events = score[chapter];
      if (!ctx || !desk || !running()) {
        while (next < events.length && events[next].t <= time) next++;
        return;
      }
      while (next < events.length && events[next].t <= time + AHEAD && events[next].t < limit - 1e-6) {
        const event = events[next++];
        play(desk, ctx.currentTime + Math.max(event.t - time, 0) + 0.01, event);
      }
    },
    seek,
    hit: (/** @type {string} */ voice) => {
      if (ctx && desk && running()) play(desk, ctx.currentTime + 0.005, { t: 0, voice, step: 0 });
    },
    pause: (/** @type {boolean} */ value) => {
      if (value) ctx?.suspend();
      else ctx?.resume();
    },
    mute: (/** @type {boolean} */ value) => {
      muted = value;
      if (ctx) gate?.gain.setTargetAtTime(value ? 0 : 1, ctx.currentTime, 0.02);
    },
    close: () => {
      ctx?.close();
      ctx = null;
      desk = null;
      channel = null;
    },
  };
};
