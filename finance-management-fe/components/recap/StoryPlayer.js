'use client';
import { useState } from 'react';
import StoryStage from '@/components/recap/StoryStage';
import StoryStart from '@/components/recap/StoryStart';
import { createPlayback } from '@/lib/recap/playback';
import { createSound } from '@/lib/recapSound';

const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';

export default function StoryPlayer({ story, privateStory, returning, onReadAsText, onClose }) {
  const [session, setSession] = useState(null);

  // Browsers allow sound only when it starts inside the tap itself.
  const play = () => {
    const sound = createSound(story);
    sound.start();
    setSession({ sound, playback: createPlayback(story, { still: window.matchMedia(REDUCED_MOTION).matches }) });
  };

  if (!session) {
    return <StoryStart story={story} returning={returning} onPlay={play} onReadAsText={onReadAsText} onClose={onClose} />;
  }
  return <StoryStage story={story} privateStory={privateStory} {...session} onClose={onClose} />;
}
