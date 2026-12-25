const FOCUS = 'focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 dark:focus-visible:ring-teal-400';
const BTN = `min-h-11 px-4 rounded-xl text-sm font-semibold transition-colors ${FOCUS}`;

export default function RecapTextView({ slides, onClose, onPlay }) {
  const [cover, ...rest] = slides;
  return (
    <main
      className="max-w-2xl mx-auto px-5"
      style={{
        paddingTop: 'calc(env(safe-area-inset-top) + 0.75rem)',
        paddingBottom: 'calc(env(safe-area-inset-bottom) + 3rem)',
      }}
    >
      <div className="flex items-center justify-between -mx-4 mb-6">
        <button type="button" autoFocus onClick={onPlay} className={`${BTN} text-teal-700 hover:bg-teal-50`}>Play story</button>
        <button type="button" onClick={onClose} className={`${BTN} text-gray-700 hover:bg-gray-100`}>Close</button>
      </div>
      <h1 className="text-3xl font-extrabold text-gray-900">{cover.title}</h1>
      {cover.text.map(line => <p key={line} className="mt-2 text-gray-600">{line}</p>)}
      {rest.map(({ id, title, text }) => (
        <section key={id} className="mt-8">
          <h2 className="text-lg font-bold text-gray-900 break-words">{title}</h2>
          {text.map(line => <p key={line} className="mt-1 text-gray-700 break-words">{line}</p>)}
        </section>
      ))}
    </main>
  );
}
