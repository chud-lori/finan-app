'use client';
import { useEffect, useRef, useState } from 'react';
import StoryEnding from '@/components/recap/StoryEnding';
import { chapterById } from '@/lib/recap/chapters';
import { optionX, QUESTION_AT, sayAnswer, waterline } from '@/lib/recap/chapters/standout';
import { css } from '@/lib/recap/colour';
import { areaAt, controlsAt, drawFrame, inkFor } from '@/lib/recap/frame';
import { FONTS } from '@/lib/recap/type';
import { loadRecapFonts } from '@/lib/recapFonts';

const HOLD_MS = 260;
const LONGEST_STEP = 0.05;
const ENDING_AT = 1.8;
const SHARPEST = 2.5;
const HIT = 'absolute min-w-11 min-h-11 rounded-2xl touch-manipulation focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-current';
const STEP = 'sr-only focus-visible:not-sr-only focus-visible:min-h-11 focus-visible:px-4 focus-visible:rounded-xl focus-visible:bg-[#0b2b2a] focus-visible:text-[#ffffff] focus:outline-none';

const readInsets = (probe) => {
  const { paddingTop, paddingRight, paddingBottom, paddingLeft } = getComputedStyle(probe);
  return {
    top: parseFloat(paddingTop),
    right: parseFloat(paddingRight),
    bottom: parseFloat(paddingBottom),
    left: parseFloat(paddingLeft),
  };
};

export default function StoryStage({ story, privateStory, playback, sound, onClose }) {
  const { moment } = playback;
  const [chapter, setChapter] = useState(0);
  const [spoken, setSpoken] = useState('');
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(false);
  const [asking, setAsking] = useState(false);
  const [ended, setEnded] = useState(false);
  const stage = useRef(null);
  const canvas = useRef(null);
  const insets = useRef(null);
  const closeButton = useRef(null);
  const soundButton = useRef(null);
  const picks = useRef(null);
  const ending = useRef(null);
  const press = useRef(null);

  const pause = (value) => {
    playback.pause(value);
    sound.pause(value);
    setPaused(value);
  };

  const mute = () => {
    playback.mute(!muted);
    sound.mute(!muted);
    setMuted(!muted);
  };

  const go = (direction) => {
    pause(false);
    playback.go(direction);
  };

  const choose = (option) => {
    if (!playback.choose(option)) return;
    pause(false);
    sound.hit(story.options[option] === story.standout.index ? 'right' : 'stamp');
    stage.current.focus({ preventScroll: true });
  };

  const again = () => {
    playback.restart();
    pause(false);
    stage.current.focus({ preventScroll: true });
  };

  useEffect(() => {
    // React clears the refs before this effect is cleaned up, and one more frame can still arrive.
    const [stageElement, canvasElement, insetsElement, closeElement, soundElement, picksElement, endingElement] =
      [stage, canvas, insets, closeButton, soundButton, picks, ending].map(ref => ref.current);
    const ctx = canvasElement.getContext('2d', { alpha: false });
    let view = { width: 0, height: 0, safe: undefined };
    let drawn = '';
    let visit = 0;
    let pick = null;
    let previous;
    let frame;

    const measure = () => {
      const width = stageElement.clientWidth;
      const height = stageElement.clientHeight;
      const ratio = Math.min(SHARPEST, window.devicePixelRatio || 1);
      canvasElement.width = Math.round(width * ratio);
      canvasElement.height = Math.round(height * ratio);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      view = { width, height, safe: readInsets(insetsElement) };
      drawn = '';
    };

    // The real buttons lie over the drawn ones and take the colour of what is under them.
    const placeButtons = (result) => {
      const { layout, buttons } = result;
      const { y, closeX, soundX } = controlsAt(layout);
      for (const [button, x] of [[closeElement, closeX], [soundElement, soundX]]) {
        const area = areaAt(result, x, y);
        button.style.left = `${x - 24}px`;
        button.style.top = `${y - 28}px`;
        if (area) button.style.color = css(inkFor(area));
      }
      if (playback.asking()) {
        const width = Math.min(layout.width * 0.24, 220);
        [...picksElement.children].forEach((button, i) => {
          const left = optionX(layout, story, story.options[i]) - width / 2;
          button.style.left = `${Math.max(0, Math.min(left, layout.width - width))}px`;
          button.style.top = `${layout.height - waterline(layout) - 52 * Math.max(layout.unit, 0.7)}px`;
          button.style.width = `${width}px`;
          button.style.height = `${Math.max(110, layout.body * 8)}px`;
        });
      }
      if (buttons) {
        endingElement.style.left = `${buttons[0]}px`;
        endingElement.style.top = `${buttons[1]}px`;
        endingElement.style.maxWidth = `${layout.width - buttons[0] - layout.margin * 0.5}px`;
      }
    };

    const paint = () => {
      const { t, drift, near, press: pressed, pick: picked, focused } = moment;
      const now = [moment.chapter, t, drift, near, pressed, picked, moment.paused, moment.muted, focused].join();
      if (now === drawn) return;
      placeButtons(drawFrame(ctx, story, moment, view));
      drawn = now;
    };

    // Tells the sound and the page what the last step changed.
    const follow = (seconds) => {
      if (playback.visits() !== visit) {
        visit = playback.visits();
        sound.enter(moment.chapter, moment.t);
        setChapter(moment.chapter);
        setSpoken(chapterById(story.chapters[moment.chapter]).say(story).join(' '));
      } else if (pick === null && typeof moment.pick === 'number') {
        sound.seek(QUESTION_AT);
        setSpoken(sayAnswer(story, moment.pick).join(' '));
      }
      pick = moment.pick;
      if (playback.inStep()) {
        sound.advance(seconds, { holding: playback.holding(), limit: playback.asking() ? QUESTION_AT : Infinity });
      }
      setAsking(playback.open());
      setEnded(moment.chapter === story.chapters.length - 1 && moment.t > ENDING_AT);
    };

    const tick = (now) => {
      const seconds = Math.min(LONGEST_STEP, (now - (previous ?? now)) / 1000);
      previous = now;
      playback.tick(seconds);
      follow(seconds);
      paint();
      frame = requestAnimationFrame(tick);
    };

    measure();
    frame = requestAnimationFrame(tick);
    const observer = new ResizeObserver(measure);
    observer.observe(stageElement);
    let mounted = true;
    loadRecapFonts().then(() => { if (mounted) drawn = ''; });
    return () => {
      mounted = false;
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [story, playback, sound, moment]);

  useEffect(() => () => sound.close(), [sound]);

  useEffect(() => {
    stage.current.focus({ preventScroll: true });
    const { style } = document.documentElement;
    const { overflow, overscrollBehavior } = style;
    style.overflow = 'hidden';
    style.overscrollBehavior = 'none';
    return () => Object.assign(style, { overflow, overscrollBehavior });
  }, []);

  useEffect(() => {
    const onVisibility = () => { if (document.hidden) pause(true); };
    const onKeyDown = (event) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key === 'ArrowRight') go(1);
      else if (event.key === 'ArrowLeft') go(-1);
      else if (event.key.toLowerCase() === 'm') mute();
      else if (asking && ['1', '2', '3'].includes(event.key)) choose(Number(event.key) - 1);
      // A focused button already answers Space itself.
      else if (event.key === ' ' && !event.target.closest?.('button')) {
        event.preventDefault();
        if (!event.repeat) pause(!paused);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('keydown', onKeyDown);
    };
  });

  const dropPress = () => {
    clearTimeout(press.current?.timer);
    press.current = null;
  };

  useEffect(() => () => clearTimeout(press.current?.timer), []);

  const onPointerDown = (event) => {
    if (!event.isPrimary || event.button) return;
    dropPress();
    const started = { held: false };
    if (!paused) {
      started.timer = setTimeout(() => {
        started.held = true;
        pause(true);
      }, HOLD_MS);
    }
    press.current = started;
  };

  const onPointerUp = (event) => {
    const started = press.current;
    dropPress();
    if (!started) return;
    if (started.held) {
      pause(false);
      return;
    }
    const x = event.clientX / stage.current.clientWidth;
    if (x > 0.64) go(1);
    else if (x < 0.3) go(-1);
    else pause(!paused);
  };

  const onPointerCancel = () => {
    if (press.current?.held) pause(false);
    dropPress();
  };

  const name = `Your year in review, chapter ${chapter + 1} of ${story.chapters.length}${paused ? ', paused' : ''}`;

  return (
    <main className="fixed inset-0 z-40 overflow-hidden bg-[#0a4a45] text-[#0b2b2a]" style={{ fontFamily: FONTS.text }} data-chapter={story.chapters[chapter]}>
      <h1 className="sr-only">Your {story.year} in review</h1>
      <div
        ref={insets}
        aria-hidden="true"
        className="absolute invisible"
        style={{ padding: 'env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)' }}
      />
      <div
        ref={stage}
        role="group"
        tabIndex={0}
        aria-label={name}
        aria-describedby="recap-keys"
        className="absolute inset-0 touch-none select-none outline-none [-webkit-tap-highlight-color:transparent] [-webkit-touch-callout:none]"
        onFocus={event => playback.focus(event.target.matches(':focus-visible'))}
        onBlur={() => playback.focus(false)}
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        onContextMenu={event => event.preventDefault()}
      >
        <canvas ref={canvas} aria-hidden="true" className="block w-full h-full" />
      </div>
      <p id="recap-keys" className="sr-only">Right arrow for next, left arrow for back, Space to pause, M for sound, Escape to close.</p>

      <div ref={picks} role="group" aria-label="Which month was it?" hidden={!asking}>
        {story.options.map((month, i) => (
          <button
            key={month}
            type="button"
            aria-label={story.months[month].name}
            className={`${HIT} text-[#4a0d26]`}
            onClick={() => choose(i)}
            onPointerEnter={() => playback.lean(i, 0.7)}
            onPointerLeave={() => playback.lean(i, 0)}
            onFocus={() => playback.lean(i, 0.7)}
            onBlur={() => playback.lean(i, 0)}
          />
        ))}
      </div>

      <div className="absolute bottom-4 inset-x-0 flex justify-center gap-2">
        <button type="button" className={STEP} onClick={() => go(-1)}>Previous</button>
        <button type="button" className={STEP} onClick={() => pause(!paused)}>{paused ? 'Continue' : 'Pause'}</button>
        <button type="button" className={STEP} onClick={() => go(1)}>Next</button>
      </div>

      <div ref={ending} className={`absolute transition-opacity duration-500 ${ended ? 'opacity-100' : 'invisible opacity-0'}`}>
        <StoryEnding story={story} privateStory={privateStory} onAgain={again} onClose={onClose} />
      </div>

      <button ref={soundButton} type="button" onClick={mute} aria-label={muted ? 'Turn the sound on' : 'Turn the sound off'} className={`${HIT} w-12 h-14`} />
      <button ref={closeButton} type="button" onClick={onClose} aria-label="Close" className={`${HIT} w-12 h-14`} />
      <p className="sr-only" aria-live="polite">{spoken}</p>
    </main>
  );
}
