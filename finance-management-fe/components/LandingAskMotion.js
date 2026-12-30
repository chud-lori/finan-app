'use client';

import { useEffect, useRef, useState } from 'react';

// The marked parts are the ones that become the chips under the question.
const QUESTION = [
  { text: 'How much did my ' },
  { text: 'car', marked: true },
  { text: ' cost in the ' },
  { text: 'last 3 months', marked: true },
  { text: '?' },
];
const LENGTH = QUESTION.reduce((sum, part) => sum + part.text.length, 0);

const CHIPS = ['Vehicle', 'Gasoline', 'Last 3 months'];

// These add up to the total in the answer.
const ENTRIES = [
  { title: 'Car service', detail: 'Vehicle, 22 August', amount: '$210' },
  { title: 'Full tank', detail: 'Gasoline, 14 September', amount: '$64' },
  { title: 'Full tank', detail: 'Gasoline, 9 July', amount: '$62' },
  { title: 'Full tank', detail: 'Gasoline, 11 August', amount: '$60' },
];

const TICK_MS = 45;
const READ_AT = LENGTH + 14;
const ANSWER_AT = READ_AT + 32;
const ENTRIES_AT = ANSWER_AT + 20;

const reveal = (shown, delay = 0) => ({
  opacity: shown ? 1 : 0,
  transform: shown ? 'none' : 'translateY(6px)',
  transition: `opacity 400ms ease ${delay}ms, transform 400ms cubic-bezier(0.16,1,0.3,1) ${delay}ms`,
});

export default function LandingAskMotion() {
  const [tick, setTick] = useState(0);
  const frame = useRef(null);

  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setTick(ENTRIES_AT);
      return undefined;
    }

    let timer;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      let at = 0;
      timer = setInterval(() => {
        at += 1;
        setTick(at);
        if (at >= ENTRIES_AT) clearInterval(timer);
      }, TICK_MS);
    }, { threshold: 0.4 });
    observer.observe(frame.current);
    return () => { observer.disconnect(); clearInterval(timer); };
  }, []);

  const read = tick >= READ_AT;
  const answered = tick >= ANSWER_AT;
  const listed = tick >= ENTRIES_AT;

  return (
    <figure ref={frame} className="mx-auto max-w-xl">
      <figcaption className="sr-only">
        Example. The question is: how much did my car cost in the last 3 months? The app reads it as the
        vehicle and gasoline categories over the last 3 months, answers $396, and lists the four entries behind it.
      </figcaption>

      <div aria-hidden="true" className="rounded-2xl border border-gray-200 bg-white p-5 sm:p-7">
        <p className="rounded-xl border border-gray-300 px-3.5 py-3 text-base text-gray-900">
          <Question typed={tick} read={read} />
        </p>

        <div className="mt-5" style={reveal(read)}>
          <p className="text-sm font-semibold text-gray-800">How I read your question</p>
          <ul className="mt-2 flex flex-wrap gap-2">
            {CHIPS.map(chip => (
              <li key={chip} className="rounded-lg bg-gray-100 px-3 py-1.5 text-sm text-gray-700">{chip}</li>
            ))}
          </ul>
        </div>

        <p className="mt-5 border-t border-gray-100 pt-5 text-lg font-semibold leading-snug tabular-nums text-gray-900" style={reveal(answered)}>
          You spent $396 on vehicle and gasoline.
        </p>

        <div className="mt-4">
          <p className="text-sm font-semibold text-gray-800" style={reveal(listed)}>Entries behind it</p>
          <ul className="mt-1 divide-y divide-gray-100">
            {ENTRIES.map((entry, i) => (
              <li key={entry.detail} className="flex items-center justify-between gap-3 py-2" style={reveal(listed, i * 90)}>
                <span className="min-w-0">
                  <span className="block text-sm text-gray-800">{entry.title}</span>
                  <span className="block text-xs text-gray-500">{entry.detail}</span>
                </span>
                <span className="text-sm font-semibold tabular-nums text-gray-900">{entry.amount}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      <p className="mt-3 text-center text-xs text-gray-500">Example figures</p>
    </figure>
  );
}

// Untyped letters are there but invisible, so the lines do not move while it types.
function Question({ typed, read }) {
  let start = 0;
  return QUESTION.map(({ text, marked }) => {
    const shown = Math.max(0, typed - start);
    start += text.length;
    return (
      <span key={text} className={`rounded transition-colors duration-500 ${marked && read ? 'bg-teal-100' : ''}`}>
        {text.slice(0, shown)}
        <span className="invisible">{text.slice(shown)}</span>
      </span>
    );
  });
}
