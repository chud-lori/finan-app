// @ts-check
import { lengthOf } from './chapters/index';
import { QUESTION_AT } from './chapters/standout';

/** @typedef {import('./types').Story} Story @typedef {import('./types').Moment} Moment */

const SKIP_SECONDS = 0.28;
const REWIND_SECONDS = 0.6;
const BEAT = 0.5;

// Where the story is and what a tap, a key or a passing moment does to it. It knows no DOM and no clock.
/** @param {Story} story @param {{ still?: boolean }} [options] `still` shows finished frames that wait to be turned. */
export const createPlayback = (story, { still = false } = {}) => {
  const last = story.chapters.length - 1;
  const question = story.chapters.indexOf('standout');
  /** @type {Moment & { pick: number|null|undefined }} */
  const moment = { chapter: 0, t: 0, drift: 0, pick: null, near: 0, press: 0, paused: false };
  let rate = 1;
  /** @type {(() => void)|null} */
  let after = null;
  let resting = false;
  let pressed = 0;
  /** @type {number|null} */
  let chosen = null;
  let beat = 0;
  let visits = 0;

  const length = () => lengthOf(story.chapters[moment.chapter]);
  const asking = () => moment.chapter === question && moment.pick === null && moment.t < QUESTION_AT + 0.06;

  /** @param {number} chapter */
  const enter = (chapter) => {
    visits++;
    moment.chapter = chapter;
    moment.t = 0;
    rate = 1;
    after = null;
    resting = false;
    pressed = 0;
    moment.press = 0;
    chosen = null;
    beat = 0;
    if (chapter <= question) moment.pick = null;
    if (still) moment.t = asking() ? QUESTION_AT : length();
  };

  const settle = () => {
    moment.pick = chosen;
    chosen = null;
    pressed = 0;
    moment.t = still ? length() : QUESTION_AT;
    if (still) moment.press = 0;
  };

  const forward = () => {
    if (moment.chapter === last) return;
    if (asking()) moment.pick = undefined;
    if (still || moment.t >= length() - 0.02) {
      enter(moment.chapter + 1);
      return;
    }
    rate = Math.max(1, (length() - moment.t) / SKIP_SECONDS);
    after = () => enter(moment.chapter + 1);
  };

  const back = () => {
    if (still || moment.chapter === 0) {
      enter(Math.max(0, moment.chapter - 1));
      return;
    }
    rate = -Math.max(moment.t / REWIND_SECONDS, 1);
    after = () => {
      const { pick } = moment;
      enter(moment.chapter - 1);
      moment.pick = moment.chapter === question && pick === null ? undefined : pick;
      moment.t = length();
      resting = true;
    };
  };

  enter(0);

  return {
    moment,
    asking,
    length,
    /** Changes whenever a chapter is entered, the same one again included. */
    visits: () => visits,
    /** The question is on screen and can be answered. */
    open: () => asking() && moment.t > 2,
    holding: () => asking() && moment.t >= QUESTION_AT,
    /** The music follows the picture only at its own speed. */
    inStep: () => rate === 1 && !moment.paused,
    finished: () => moment.chapter === last && moment.t >= length(),
    restart: () => {
      moment.drift = 0;
      moment.paused = false;
      enter(0);
    },
    pause: (/** @type {boolean} */ value) => { moment.paused = value; },
    mute: (/** @type {boolean} */ value) => { moment.muted = value; },
    focus: (/** @type {boolean} */ value) => { moment.focused = value; },
    go: (/** @type {number} */ direction) => {
      if (after) return;
      moment.paused = false;
      resting = false;
      if (direction > 0) forward();
      else back();
    },
    /** A finger or a pointer near one of the three months. */
    lean: (/** @type {number} */ option, /** @type {number} */ amount) => {
      if (chosen !== null) return;
      if (amount) moment.near = option;
      pressed = amount;
    },
    choose: (/** @type {number} */ option) => {
      if (!asking() || chosen !== null) return false;
      moment.paused = false;
      moment.near = option;
      pressed = 1;
      chosen = story.options[option];
      if (still) settle();
      return true;
    },
    tick: (/** @type {number} */ seconds) => {
      if (moment.paused) return;
      moment.press = (moment.press ?? 0) + (pressed - (moment.press ?? 0)) * (1 - Math.exp(-seconds * 11));
      const previousBeat = Math.floor(beat / BEAT);
      beat += seconds;
      if (still || (moment.chapter === last && moment.t >= length() && rate === 1)) return;
      moment.drift += seconds;
      // The answer starts on the next beat, half a second away at most.
      if (chosen !== null && moment.t >= QUESTION_AT && Math.floor(beat / BEAT) !== previousBeat) settle();
      moment.t += seconds * rate;
      if (rate < 0 && moment.t <= 0) after?.();
      else if (asking() && moment.t > QUESTION_AT) moment.t = QUESTION_AT;
      else if (moment.t >= length()) {
        moment.t = length();
        if (after) after();
        else if (moment.chapter < last && !resting) enter(moment.chapter + 1);
      }
    },
  };
};
