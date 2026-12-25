// @ts-check
import { CHORDS } from './score';

/** @typedef {import('./types').SoundEvent} SoundEvent
 *  @typedef {{ ctx: BaseAudioContext, input: AudioNode, output: AudioNode, echo: AudioNode, hiss: AudioBuffer }} Desk
 *  @typedef {{ type?: OscillatorType, pitch: number, to?: number, detune?: number, attack?: number, hold?: number,
 *    release: number, peak: number, cut?: number, cutTo?: number, echo?: boolean }} Tone
 *  @typedef {{ type?: BiquadFilterType, pitch: number, to?: number, over?: number, q?: number, attack?: number,
 *    release: number, peak: number }} Noise */

const SILENT = 0.0001;

/** @param {BaseAudioContext} ctx @returns {AudioBuffer} */
const whiteNoise = (ctx) => {
  const buffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const samples = buffer.getChannelData(0);
  let seed = 1;
  for (let i = 0; i < samples.length; i++) {
    seed = (seed * 16807) % 2147483647;
    samples[i] = seed / 1073741823.5 - 1;
  }
  return buffer;
};

// The mixing desk: everything passes a soft filter and a compressor, plucked notes also an echo.
/** @param {BaseAudioContext} ctx @returns {Desk} */
export const createDesk = (ctx) => {
  const output = new GainNode(ctx, { gain: 0.8 });
  const soften = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 6000 });
  const compress = new DynamicsCompressorNode(ctx, { threshold: -18, ratio: 4, attack: 0.005 });
  // The compressor raises the level again, and the reveal would pass full scale without this.
  const trim = new GainNode(ctx, { gain: 0.7 });
  output.connect(soften).connect(compress).connect(trim).connect(ctx.destination);

  const echo = new GainNode(ctx, { gain: 0.25 });
  const delay = new DelayNode(ctx, { maxDelayTime: 1, delayTime: 0.375 });
  const damp = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 2000 });
  const feedback = new GainNode(ctx, { gain: 0.3 });
  echo.connect(delay).connect(damp).connect(feedback).connect(delay);
  delay.connect(output);
  return { ctx, input: output, output, echo, hiss: whiteNoise(ctx) };
};

/** @param {AudioParam} gain @param {number} t @param {{ attack: number, hold: number, release: number, peak: number }} shape */
const envelope = (gain, t, { attack, hold, release, peak }) => {
  gain.setValueAtTime(SILENT, t);
  gain.linearRampToValueAtTime(peak, t + attack);
  gain.setValueAtTime(peak, t + attack + hold);
  gain.exponentialRampToValueAtTime(SILENT, t + attack + hold + release);
};

/** @param {Desk} desk @param {number} t @param {Tone} options */
const tone = ({ ctx, input, echo: echoInput }, t, options) => {
  const { type = 'sine', pitch, to, detune = 0, attack = 0.005, hold = 0, release, peak, cut, cutTo, echo } = options;
  const source = new OscillatorNode(ctx, { type, detune });
  source.frequency.setValueAtTime(pitch, t);
  if (to) source.frequency.exponentialRampToValueAtTime(to, t + (to < 45 ? 0.5 : 0.12));
  const gain = new GainNode(ctx, { gain: 0 });
  envelope(gain.gain, t, { attack, hold, release, peak });
  if (cut) {
    const filter = new BiquadFilterNode(ctx, { type: 'lowpass', Q: 0.7 });
    filter.frequency.setValueAtTime(cut, t);
    if (cutTo) filter.frequency.exponentialRampToValueAtTime(cutTo, t + 0.3);
    source.connect(filter).connect(gain);
  } else {
    source.connect(gain);
  }
  gain.connect(input);
  if (echo) gain.connect(echoInput);
  source.start(t);
  source.stop(t + attack + hold + release + 0.02);
};

/** @param {Desk} desk @param {number} t @param {Noise} options */
const noise = ({ ctx, input, hiss }, t, options) => {
  const { type = 'bandpass', pitch, to, over = 0, q = 1, attack = 0.002, release, peak } = options;
  const source = new AudioBufferSourceNode(ctx, { buffer: hiss, loop: true });
  const filter = new BiquadFilterNode(ctx, { type, Q: q });
  filter.frequency.setValueAtTime(pitch, t);
  if (to) filter.frequency.exponentialRampToValueAtTime(to, t + over);
  const gain = new GainNode(ctx, { gain: 0 });
  envelope(gain.gain, t, { attack, hold: 0, release, peak });
  source.connect(filter).connect(gain).connect(input);
  source.start(t);
  source.stop(t + attack + release + 0.02);
};

const TICKS = [1, 1.122, 1.26, 1.498, 1.682];
const STAMPS = [523.25, 587.33, 698.46, 880];

/** @type {Record<string, (desk: Desk, t: number, event: SoundEvent) => void>} */
const VOICES = {
  pad: (desk, t, { chord = 'F', length = 2, cut }) => CHORDS[chord].pad.forEach(pitch => [-7, 7].forEach(detune => tone(desk, t, {
    type: 'sawtooth', pitch, detune, cut, peak: 0.045,
    attack: Math.min(0.4, length / 3), hold: length - 0.4, release: length < 2 ? 0.05 : 0.8,
  }))),
  bass: (desk, t, { pitch = 0, length = 0.5 }) => tone(desk, t, { type: 'triangle', pitch, attack: 0.01, hold: length - 0.3, release: 0.3, peak: 0.26 }),
  pluck: (desk, t, { pitch = 0, loud = 1 }) => {
    tone(desk, t, { type: 'triangle', pitch, release: 0.35, peak: 0.13 * loud, cut: 2500, echo: true });
    tone(desk, t, { pitch: pitch * 2, release: 0.2, peak: 0.035 * loud });
  },
  kick: (desk, t) => tone(desk, t, { pitch: 150, to: 45, attack: 0.002, release: 0.25, peak: 0.55 }),
  shake: (desk, t) => noise(desk, t, { pitch: 7000, release: 0.05, peak: 0.07 }),
  swish: (desk, t) => noise(desk, t, { pitch: 400, to: 2400, over: 0.18, q: 1.5, attack: 0.08, release: 0.14, peak: 0.12 }),
  tick: (desk, t, { step = 0 }) => {
    noise(desk, t, { type: 'highpass', pitch: 3000, release: 0.012, peak: 0.06 });
    tone(desk, t, { type: 'triangle', pitch: 440 * TICKS[step % 5] * (step > 5 ? 1.5 : 1), release: 0.07, peak: 0.05 });
  },
  clock: (desk, t, { step = 0 }) => tone(desk, t, { pitch: step % 2 ? 660 : 880, release: 0.05, peak: 0.09 }),
  right: (desk, t) => [698.46, 880, 1046.5].forEach((pitch, i) =>
    tone(desk, t + i * 0.08, { type: 'triangle', pitch, release: 0.5, peak: 0.13, echo: true })),
  stamp: (desk, t, { step = 0 }) => {
    tone(desk, t, { pitch: 120, to: 50, release: 0.16, peak: 0.45 });
    noise(desk, t, { pitch: 1800, release: 0.05, peak: 0.16 });
    tone(desk, t + 0.05, { type: 'triangle', pitch: STAMPS[step % 4], release: 0.4, peak: 0.1, echo: true });
  },
  riser: (desk, t) => noise(desk, t, { pitch: 300, to: 6000, over: 1.5, attack: 1.48, release: 0.02, peak: 0.16 }),
  reveal: (desk, t) => {
    tone(desk, t, { pitch: 90, to: 40, attack: 0.002, release: 0.9, peak: 0.7 });
    noise(desk, t, { type: 'highpass', pitch: 5000, release: 1.2, peak: 0.1 });
    CHORDS.F.pad.forEach(pitch => tone(desk, t, { type: 'sawtooth', pitch, hold: 0.4, release: 1.6, peak: 0.07, cut: 400, cutTo: 4000 }));
    [698.46, 880, 1046.5, 1318.5, 1568].forEach((pitch, i) => {
      tone(desk, t + i * 0.07, { pitch, release: 0.9, peak: 0.08, echo: true });
      tone(desk, t + i * 0.07, { pitch: pitch * 2.76, release: 0.4, peak: 0.014 });
    });
  },
};

/** @param {Desk} desk @param {number} t @param {SoundEvent} event */
export const play = (desk, t, event) => VOICES[event.voice](desk, t, event);
