import { storyLength } from '@/lib/recap/score';
import { FONTS } from '@/lib/recap/type';

const FOCUS = 'focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-teal-700 dark:focus-visible:ring-teal-400 dark:focus-visible:ring-offset-slate-900';
const QUIET = `min-h-12 px-3 rounded-2xl font-medium text-gray-700 hover:bg-gray-100 transition-colors ${FOCUS}`;

export default function StoryStart({ story, returning, onPlay, onReadAsText, onClose }) {
  const length = storyLength(story.chapters) > 40 ? 'in about a minute' : 'in under a minute';
  return (
    <main
      className="fixed inset-0 z-40 bg-gray-50 overflow-y-auto"
      style={{
        fontFamily: FONTS.text,
        paddingTop: 'max(9vh, calc(env(safe-area-inset-top) + 1.5rem))',
        paddingRight: 'calc(env(safe-area-inset-right) + 1.625rem)',
        paddingBottom: 'calc(env(safe-area-inset-bottom) + 1.5rem)',
        paddingLeft: 'calc(env(safe-area-inset-left) + 1.625rem)',
      }}
    >
      <div className="max-w-2xl mx-auto">
        <h1
          className="text-gray-900 text-[clamp(2.75rem,12vw,5.25rem)] leading-none tracking-tight font-normal"
          style={{ fontFamily: FONTS.display }}
        >
          {story.inProgress ? `Your ${story.year} so far` : `Your ${story.year} is ready`}
        </h1>
        <p className="mt-4 max-w-md text-lg text-gray-600">Your money in {story.year} {length}, with music.</p>
        <p className="mt-2 max-w-md text-gray-600">Tap the right side to move on, the left side to go back, and the middle to pause.</p>
        <button
          type="button"
          onClick={onPlay}
          className={`mt-7 inline-flex items-center gap-3 min-h-13 pl-6 pr-7 rounded-2xl bg-teal-700 text-white text-lg font-medium hover:bg-teal-800 transition-colors ${FOCUS}`}
        >
          <svg width="14" height="16" viewBox="0 0 14 16" aria-hidden="true">
            <path fill="currentColor" d="M1.5 1.2v13.6c0 .6.6.9 1.1.6l10.6-6.8c.5-.3.5-.9 0-1.2L2.6.6c-.5-.3-1.1 0-1.1.6z" />
          </svg>
          Play
        </button>
        <div className="mt-2 -ml-3 flex">
          <button type="button" autoFocus={returning} onClick={onReadAsText} className={QUIET}>Read as text</button>
          <button type="button" onClick={onClose} className={QUIET}>Close</button>
        </div>
      </div>
    </main>
  );
}
