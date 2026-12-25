import { storyAsText } from '@/lib/recap/text';

const FOCUS = 'focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 dark:focus-visible:ring-teal-400';
const BTN = `min-h-11 px-4 rounded-xl text-sm font-semibold transition-colors ${FOCUS}`;

export default function RecapTextView({ story, onClose, onPlay }) {
  const { title, intro, sections } = storyAsText(story);
  return (
    <main
      className="max-w-2xl mx-auto"
      style={{
        paddingTop: 'calc(env(safe-area-inset-top) + 0.75rem)',
        paddingRight: 'calc(env(safe-area-inset-right) + 1.25rem)',
        paddingBottom: 'calc(env(safe-area-inset-bottom) + 3rem)',
        paddingLeft: 'calc(env(safe-area-inset-left) + 1.25rem)',
      }}
    >
      <div className="flex items-center justify-between -mx-4 mb-6">
        <button type="button" autoFocus onClick={onPlay} className={`${BTN} text-teal-700 hover:bg-teal-50`}>Back to the story</button>
        <button type="button" onClick={onClose} className={`${BTN} text-gray-700 hover:bg-gray-100`}>Close</button>
      </div>
      <h1 className="text-3xl font-extrabold text-gray-900">{title}</h1>
      {intro.map(line => <p key={line} className="mt-2 text-gray-600">{line}</p>)}
      {sections.map(({ id, title: heading, lines }) => (
        <section key={id} className="mt-8">
          <h2 className="text-lg font-bold text-gray-900">{heading}</h2>
          {lines.map((line, i) => <p key={i} className="mt-1 text-gray-700 break-words">{line}</p>)}
        </section>
      ))}
    </main>
  );
}
