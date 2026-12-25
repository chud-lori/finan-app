// @ts-check
import { drawFrame } from './recap/frame';
import { chapterAt, scoreFor, storyLength } from './recap/score';
import { lengthOf } from './recap/chapters/index';
import { createDesk, play } from './recap/synth';

/** @typedef {import('./recap/types').Story} Story */

const WIDTH = 720;
const HEIGHT = 1280;
const FRAMES_PER_SECOND = 30;
const BITRATE = 3_000_000;
const SAMPLE_RATE = 48_000;
const CHANNELS = 2;
const AUDIO_BITRATE = 128_000;
const FADE_SECONDS = 0.4;
// Level 3.1 of the high, main and baseline profiles covers 720 by 1280 at 30 frames a second.
const CODECS = ['avc1.64001f', 'avc1.4d401f', 'avc1.42e01f'];

const videoConfig = (/** @type {string} */ codec) => ({
  codec, width: WIDTH, height: HEIGHT, framerate: FRAMES_PER_SECOND, bitrate: BITRATE,
});

// Firefox says yes to H.264 but writes a header that other players reject.
/** @param {string} [userAgent] */
export const writesBrokenH264 = (userAgent = navigator.userAgent) => /\bFirefox\//.test(userAgent);

/** @returns {Promise<string|null>} The codec to use, or null when this browser cannot make the video. */
export const findVideoCodec = async () => {
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined' || writesBrokenH264()) return null;
  for (const codec of CODECS) {
    try {
      const { supported } = await VideoEncoder.isConfigSupported(videoConfig(codec));
      if (supported) return codec;
    } catch {}
  }
  return null;
};

const canEncodeSound = async () => {
  if (typeof AudioEncoder === 'undefined' || typeof OfflineAudioContext === 'undefined') return false;
  try {
    const { supported } = await AudioEncoder.isConfigSupported({
      codec: 'mp4a.40.2', sampleRate: SAMPLE_RATE, numberOfChannels: CHANNELS, bitrate: AUDIO_BITRATE,
    });
    return Boolean(supported);
  } catch {
    return false;
  }
};

/** @param {Story} story @param {number} seconds */
const renderMusic = (story, seconds) => {
  const ctx = new OfflineAudioContext(CHANNELS, Math.round(seconds * SAMPLE_RATE), SAMPLE_RATE);
  const desk = createDesk(ctx);
  const channel = new GainNode(ctx);
  channel.gain.setValueAtTime(1, seconds - FADE_SECONDS);
  channel.gain.linearRampToValueAtTime(0, seconds);
  channel.connect(desk.output);
  let start = 0;
  scoreFor(story.chapters).forEach((events, i) => {
    events.forEach(event => play({ ...desk, input: channel }, start + event.t, event));
    start += lengthOf(story.chapters[i]);
  });
  return ctx.startRendering();
};

// Hands the page a turn. Unlike a timer, a message is not slowed down in a hidden tab.
const breathe = () => new Promise((resolve) => {
  const { port1, port2 } = new MessageChannel();
  port1.onmessage = () => {
    port1.close();
    resolve(undefined);
  };
  port2.postMessage(null);
});

/** @typedef {{ file: File, silent: boolean }} RecapVideo */

class SoundError extends Error {}

// Draws and encodes every frame on this device, as fast as the encoder takes them.
/** @param {Story} story
 *  @param {{ codec: string, signal: AbortSignal, onProgress: (part: number) => void, withSound: boolean }} options
 *  @returns {Promise<RecapVideo>} */
const encode = async (story, { codec, signal, onProgress, withSound }) => {
  const { Output, Mp4OutputFormat, BufferTarget, CanvasSource, AudioBufferSource } = await import('mediabunny');
  signal.throwIfAborted();

  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const ctx = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d', { alpha: false }));
  const scale = WIDTH / 390;
  ctx.scale(scale, scale);
  const view = { width: WIDTH / scale, height: HEIGHT / scale, bare: true };

  const target = new BufferTarget();
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target });
  const frames = new CanvasSource(canvas, { codec: 'avc', fullCodecString: codec, bitrate: BITRATE });
  output.addVideoTrack(frames, { frameRate: FRAMES_PER_SECOND });
  const music = withSound ? new AudioBufferSource({ codec: 'aac', bitrate: AUDIO_BITRATE }) : null;
  if (music) output.addAudioTrack(music);
  // An encoder can stall between frames, so cancelling frees it without waiting for the next one.
  signal.addEventListener('abort', () => { output.cancel().catch(() => {}); }, { once: true });

  try {
    const seconds = storyLength(story.chapters);
    await output.start();
    const sound = music && renderMusic(story, seconds).then(async (rendered) => {
      await music.add(rendered);
      music.close();
    });
    /** @type {SoundError|null} */
    let soundError = null;
    sound?.catch((cause) => { soundError = new SoundError('The music could not be added', { cause }); });
    const total = Math.round(seconds * FRAMES_PER_SECOND);
    for (let frame = 0; frame < total; frame++) {
      signal.throwIfAborted();
      if (soundError) throw soundError;
      const time = frame / FRAMES_PER_SECOND;
      drawFrame(ctx, story, { ...chapterAt(story.chapters, time), drift: time, pick: undefined }, view);
      await frames.add(time, 1 / FRAMES_PER_SECOND);
      if (frame % 6 === 0) {
        onProgress(frame / total);
        // Lets the page answer a tap on Cancel and show the progress.
        await breathe();
      }
    }
    await sound?.catch(() => {});
    if (soundError) throw soundError;
    await output.finalize();
  } catch (error) {
    if (output.state !== 'finalized') await output.cancel().catch(() => {});
    throw error;
  }
  signal.throwIfAborted();
  if (!target.buffer) throw new Error('The video came out empty');
  return {
    file: new File([target.buffer], `my-${story.year}.mp4`, { type: 'video/mp4' }),
    silent: !withSound,
  };
};

// A device can claim to encode sound and then fail, so the video is made once more without it.
/** @param {Story} story @param {{ codec: string, signal: AbortSignal, onProgress: (part: number) => void }} options
 *  @returns {Promise<RecapVideo>} */
export const makeVideo = async (story, options) => {
  const withSound = await canEncodeSound();
  try {
    return await encode(story, { ...options, withSound });
  } catch (error) {
    if (!(error instanceof SoundError) || options.signal.aborted) throw error;
    console.warn('Year story video made without music', error.cause);
    return encode(story, { ...options, withSound: false });
  }
};
