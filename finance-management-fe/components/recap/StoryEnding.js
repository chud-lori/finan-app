'use client';
import { useEffect, useRef, useState } from 'react';
import { loadRecapFonts } from '@/lib/recapFonts';
import { canShareFile, makePicture, saveFile, savesFromShareSheet, shareFile } from '@/lib/recapFiles';
import { findVideoCodec, makeVideo } from '@/lib/recapVideo';

const FOCUS = 'focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0a4a45]';
const SOFT = `min-h-12 px-4 rounded-2xl bg-[#dff1ec] text-[#0a4a45] font-medium hover:bg-[#cfe9e2] transition-colors ${FOCUS}`;
const PLAIN = `min-h-11 px-2 -ml-2 rounded-xl text-[#3f5a58] hover:text-[#0b2b2a] transition-colors ${FOCUS}`;
const LINE = 'mb-3 text-[#0b2b2a]';

const canShareVideo = file => canShareFile(file.name, file.type);
const needsSheet = file => savesFromShareSheet() && canShareVideo(file);

export default function StoryEnding({ story, privateStory, onAgain, onClose }) {
  const [codec, setCodec] = useState(null);
  const [step, setStep] = useState('buttons');
  const [percent, setPercent] = useState(0);
  const [video, setVideo] = useState(null);
  const [notice, setNotice] = useState('');
  const making = useRef(null);
  const panel = useRef(null);
  const moved = useRef(false);

  useEffect(() => {
    let alive = true;
    findVideoCodec().then((found) => { if (alive) setCodec(found); });
    return () => {
      alive = false;
      making.current?.abort();
    };
  }, []);

  // The button that was pressed is gone after each step, so focus moves to the first one of the next.
  useEffect(() => {
    if (moved.current) panel.current.querySelector('button')?.focus({ preventScroll: true });
    moved.current = true;
  }, [step]);

  const goTo = (next) => {
    setNotice('');
    setStep(next);
  };

  const withPicture = async (send) => {
    try {
      await loadRecapFonts();
      await send(await makePicture(story));
    } catch {
      setNotice('The image could not be made. Try again.');
    }
  };

  const startVideo = async (subject) => {
    const controller = new AbortController();
    making.current = controller;
    setPercent(0);
    goTo('making');
    try {
      await loadRecapFonts();
      const made = await makeVideo(subject, {
        codec,
        signal: controller.signal,
        onProgress: part => setPercent(Math.floor(part * 100)),
      });
      setVideo(made);
      setStep('ready');
      if (!needsSheet(made.file)) saveFile(made.file);
    } catch (error) {
      if (controller.signal.aborted) return;
      console.error('Year story video failed', error);
      setStep('failed');
    }
  };

  const cancel = () => {
    making.current?.abort();
    goTo('buttons');
  };

  const leave = () => {
    if (step === 'making') cancel();
    else goTo('buttons');
  };

  const onKeyDown = (event) => {
    if (event.key !== 'Escape' || step === 'buttons') return;
    event.stopPropagation();
    leave();
  };

  const shareable = canShareFile('my-year.png', 'image/png');

  return (
    <div ref={panel} onKeyDown={onKeyDown} className="text-base">
      {step === 'buttons' && (
        <>
          <div className="flex flex-wrap gap-1.5 sm:gap-2.5">
            <button type="button" onClick={() => withPicture(saveFile)} className={SOFT}>Save image</button>
            {codec && <button type="button" onClick={() => goTo(video ? 'ready' : 'choose')} className={SOFT}>Save video</button>}
            {shareable && <button type="button" onClick={() => withPicture(shareFile)} className={SOFT}>Share</button>}
          </div>
          <div className="mt-1.5 flex flex-wrap gap-x-4">
            <button type="button" onClick={onAgain} className={PLAIN}>Watch again</button>
            <button type="button" onClick={onClose} className={PLAIN}>Back to the app</button>
          </div>
        </>
      )}
      {step === 'choose' && (
        <div role="group" aria-label="Save video">
          <p className={LINE}>Show your amounts in the video?</p>
          <div className="flex flex-wrap gap-1.5 sm:gap-2.5">
            <button type="button" onClick={() => startVideo(privateStory)} className={SOFT}>Without amounts</button>
            <button type="button" onClick={() => startVideo(story)} className={SOFT}>With amounts</button>
          </div>
          <button type="button" onClick={leave} className={`mt-1.5 ${PLAIN}`}>Back</button>
        </div>
      )}
      {step === 'making' && (
        <>
          <p className={`${LINE} tabular-nums`} role="progressbar" aria-label="Making your video" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
            Making your video, {percent}%
          </p>
          <p className={LINE}>Keep this page open until it is ready.</p>
          <button type="button" onClick={cancel} className={SOFT}>Cancel</button>
        </>
      )}
      {step === 'ready' && (
        <>
          <p className={LINE}>{needsSheet(video.file) ? 'Your video is ready.' : 'Your video is ready. Look for it in your downloads.'}{video.silent && ' This browser cannot add the music, so it has no sound.'}</p>
          <div className="flex flex-wrap gap-1.5 sm:gap-2.5">
            {needsSheet(video.file)
              ? <button type="button" onClick={() => shareFile(video.file)} className={SOFT}>Save or share</button>
              : (
                <>
                  <button type="button" onClick={() => saveFile(video.file)} className={SOFT}>Save again</button>
                  {canShareVideo(video.file) && <button type="button" onClick={() => shareFile(video.file)} className={SOFT}>Share</button>}
                </>
              )}
          </div>
          <div className="mt-1.5 flex flex-wrap gap-x-4">
            <button type="button" onClick={() => goTo('choose')} className={PLAIN}>Make another</button>
            <button type="button" onClick={leave} className={PLAIN}>Back</button>
          </div>
        </>
      )}
      {step === 'failed' && (
        <>
          <p className={LINE}>The video could not be made on this device.</p>
          <button type="button" onClick={() => goTo('choose')} className={SOFT}>Try again</button>
          <div className="mt-1.5"><button type="button" onClick={leave} className={PLAIN}>Back</button></div>
        </>
      )}
      <p role="status" className="text-sm text-[#0b2b2a] empty:hidden">{notice}</p>
      <p role="status" className="sr-only">{step === 'ready' ? 'Your video is ready.' : ''}</p>
    </div>
  );
}
