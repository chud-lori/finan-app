'use client';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useTheme } from '@/components/ThemeContext';
import { drawSlide, PALETTES } from '@/lib/recapCanvas';

const SLIDE_MS = 4000;
const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';
const FOCUS = 'focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 dark:focus-visible:ring-teal-400';
const QUIET_BTN = `min-h-11 px-4 rounded-xl text-sm font-semibold text-gray-700 hover:bg-gray-100 aria-disabled:opacity-40 aria-disabled:cursor-default transition-colors ${FOCUS}`;
const PRIMARY_BTN = `min-h-11 min-w-24 px-5 rounded-xl bg-teal-700 text-white text-sm font-semibold hover:bg-teal-800 transition-colors focus-visible:ring-offset-2 dark:focus-visible:ring-offset-slate-900 ${FOCUS}`;

const subscribeMotion = (onChange) => {
  const query = window.matchMedia(REDUCED_MOTION);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
};

export default function StoryPlayer({ slides, onClose, onReadAsText, returning }) {
  const { dark } = useTheme();
  const reduced = useSyncExternalStore(subscribeMotion, () => window.matchMedia(REDUCED_MOTION).matches, () => false);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(true);
  const canvasRef = useRef(null);
  const segmentRef = useRef(null);
  const elapsed = useRef(0);

  const slide = slides[index];
  const last = slides.length - 1;

  const goTo = (next) => {
    if (next < 0 || next > last) return;
    // A paused story shows each slide finished rather than frozen before its bars grow.
    elapsed.current = playing ? 0 : SLIDE_MS;
    setIndex(next);
  };

  const togglePlaying = () => {
    if (!playing && elapsed.current >= SLIDE_MS) {
      elapsed.current = 0;
      if (index === last) setIndex(0);
    }
    setPlaying(!playing);
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    const paint = () => {
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      const ratio = window.devicePixelRatio || 1;
      const pixelWidth = Math.round(width * ratio);
      const pixelHeight = Math.round(height * ratio);
      if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
        canvas.width = pixelWidth;
        canvas.height = pixelHeight;
      }
      const t = reduced ? 1 : elapsed.current / SLIDE_MS;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      drawSlide(ctx, slide, t, dark ? PALETTES.dark : PALETTES.light, { width, height });
      segmentRef.current.style.transform = `scaleX(${t})`;
    };

    let frame;
    let previous;
    const tick = (now) => {
      elapsed.current = Math.min(elapsed.current + now - (previous ?? now), SLIDE_MS);
      previous = now;
      paint();
      if (elapsed.current < SLIDE_MS) {
        frame = requestAnimationFrame(tick);
      } else if (index < last) {
        elapsed.current = 0;
        setIndex(index + 1);
      } else {
        setPlaying(false);
      }
    };

    paint();
    if (playing && !reduced) frame = requestAnimationFrame(tick);
    const observer = new ResizeObserver(paint);
    observer.observe(canvas);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [slide, index, last, playing, reduced, dark]);

  useEffect(() => {
    const onVisibility = () => { if (document.hidden) setPlaying(false); };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key === 'ArrowRight') goTo(index + 1);
      else if (e.key === 'ArrowLeft') goTo(index - 1);
      // A focused button already answers Space itself.
      else if (e.key === ' ' && !reduced && !e.target.closest?.('button')) {
        e.preventDefault();
        if (!e.repeat) togglePlaying();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  return (
    <main
      className="fixed inset-x-0 top-0 h-dvh z-40 bg-gray-50"
      style={{
        paddingTop: 'env(safe-area-inset-top)',
        paddingRight: 'env(safe-area-inset-right)',
        paddingBottom: 'env(safe-area-inset-bottom)',
        paddingLeft: 'env(safe-area-inset-left)',
      }}
    >
      <div className="h-full max-w-2xl mx-auto flex flex-col">
        <h1 className="sr-only">Year in review</h1>
        <div className="flex gap-1 px-4 pt-3" aria-hidden="true">
          {slides.map(({ id }, i) => (
            <span key={id} className="flex-1 h-1 rounded-full bg-gray-200 overflow-hidden">
              <span
                key={i === index ? 'current' : 'other'}
                ref={i === index ? segmentRef : undefined}
                className="block h-full bg-teal-600 origin-left"
                style={{ transform: `scaleX(${i < index ? 1 : 0})` }}
              />
            </span>
          ))}
        </div>
        <div className="flex items-center justify-between px-2 pt-1">
          <button type="button" autoFocus={returning} onClick={onReadAsText} className={QUIET_BTN}>Read as text</button>
          <button type="button" onClick={onClose} className={QUIET_BTN}>Close</button>
        </div>

        <div className="relative flex-1 min-h-0">
          <canvas
            ref={canvasRef}
            role="img"
            aria-label={`Slide ${index + 1} of ${slides.length}`}
            className="absolute inset-0 w-full h-full"
          />
        </div>
        {/* Slides change faster than speech, so only a stepped or paused story is announced. */}
        <div className="sr-only" aria-live={playing && !reduced ? 'off' : 'polite'}>
          <p>{slide.title}</p>
          {slide.text.map(line => <p key={line}>{line}</p>)}
        </div>

        <div className="flex items-center justify-center gap-3 px-4 pt-2 pb-4">
          <button type="button" onClick={() => goTo(index - 1)} aria-disabled={index === 0} className={QUIET_BTN}>Previous</button>
          {!reduced && (
            <button type="button" onClick={togglePlaying} className={PRIMARY_BTN}>{playing ? 'Pause' : 'Play'}</button>
          )}
          <button type="button" onClick={() => goTo(index + 1)} aria-disabled={index === last} className={QUIET_BTN}>Next</button>
        </div>
      </div>
    </main>
  );
}
