'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useFormatAmount } from '@/components/CurrencyContext';
import { answerFilter, askMoney, getAiStatus } from '@/lib/api';
import {
  answerSentence, canRemoveChip, describeComparison, entriesLabel, formatPeriod, partialNote, periodOptions, searchedSentence,
} from '@/lib/askAnswer';
import { capitalizeFirst as cap, formatDay } from '@/lib/format';

const EXAMPLES = ['Did I spend more than last month?', 'How much did I spend on food in the last 3 months?', 'What was my biggest expense this year?'];
const FIELD = 'ask-question';
const FIRST_ROWS = 5;

const Heading = ({ children }) => <h3 className="text-sm font-semibold text-gray-800">{children}</h3>;

function Waiting({ question }) {
  const words = question.split(/\s+/);
  const step = Math.min(180, 2400 / words.length);
  return (
    <div className="mt-5">
      <p className="text-base font-medium text-gray-800 leading-loose break-words">
        {words.map((word, i) => (
          <span key={i}><span className="ask-word rounded px-0.5" style={{ animationDelay: `${i * step}ms`, animationDuration: `${words.length * step + 1400}ms` }}>{word}</span>{' '}</span>
        ))}
      </p>
      <p className="text-xs text-gray-500 mt-2">Working out which entries you mean. Usually a few seconds.</p>
    </div>
  );
}

function Rows({ rows }) {
  const [all, setAll] = useState(false);
  return (
    <>
      <ul className="mt-1 divide-y divide-gray-100">
        {(all ? rows : rows.slice(0, FIRST_ROWS)).map(row => (
          <li key={row.key} className="py-2 flex items-center justify-between gap-3">
            <span className="min-w-0 flex-1">
              <span className="block text-sm text-gray-800 break-words">{row.title}</span>
              <span className="block text-xs text-gray-500">{row.detail}</span>
            </span>
            <span className="text-sm font-semibold text-gray-900 tabular-nums whitespace-nowrap">{row.amount}</span>
          </li>
        ))}
      </ul>
      {rows.length > FIRST_ROWS && (
        <button type="button" onClick={() => setAll(!all)} className="py-1 text-xs font-medium text-teal-700 hover:underline pointer-coarse:min-h-11">
          {all ? 'Show fewer' : `Show all ${rows.length}`}
        </button>
      )}
    </>
  );
}

function Comparison({ comparison }) {
  const most = Math.max(...comparison.rows.map(r => r.amount ?? 0));
  return (
    <div>
      <Heading>{comparison.title}</Heading>
      <ul className="mt-2 space-y-3">
        {comparison.rows.map((row, i) => (
          <li key={i}>
            <span className="flex items-baseline justify-between gap-3">
              <span className="text-xs text-gray-600">{row.dates}</span>
              <span className="text-sm font-semibold text-gray-900 tabular-nums whitespace-nowrap">{row.text}</span>
            </span>
            <span className="block w-full bg-gray-100 rounded-full h-1.5 mt-1 overflow-hidden">
              <span className={`block h-1.5 rounded-full transition-all duration-500 ${i ? 'bg-gray-400' : 'bg-teal-400'}`} style={{ width: `${most > 0 ? ((row.amount ?? 0) / most) * 100 : 0}%` }} />
            </span>
          </li>
        ))}
      </ul>
      {comparison.difference && <p className="mt-2 text-sm text-gray-700 tabular-nums">{comparison.difference}</p>}
    </div>
  );
}

function Chip({ label, name, onRemove }) {
  return (
    <li className={`flex items-center rounded-lg bg-gray-100 pl-3 text-sm text-gray-700 min-h-8 pointer-coarse:min-h-11 ${onRemove ? '' : 'pr-3'}`}>
      <span className="min-w-0 break-words">{label}</span>
      {onRemove && (
        <button type="button" onClick={onRemove} aria-label={`Remove ${name}`}
          className="self-stretch px-2.5 pointer-coarse:min-w-10 rounded-lg text-gray-600 hover:text-gray-900 focus-visible:outline-2 focus-visible:outline-teal-600">
          <svg aria-hidden="true" className="w-3.5 h-3.5 mx-auto" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
        </button>
      )}
    </li>
  );
}

function Reading({ filter, onChange }) {
  const removable = canRemoveChip(filter);
  const without = (key, item) => () => onChange({ ...filter, [key]: filter[key].filter(x => x !== item) });
  return (
    <div>
      <Heading>How I read your question</Heading>
      <p className="text-xs text-gray-500 mt-0.5">Not right? Change it here. It does not count as a question.</p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <ul className="contents">
          {!filter.categories.length && <Chip label={`All ${filter.type}`} />}
          {filter.categories.map(c => <Chip key={c} label={cap(c)} name={cap(c)} onRemove={removable ? without('categories', c) : undefined} />)}
          {filter.words.map(w => <Chip key={w} label={`Mentions "${w}"`} name={`the word ${w}`} onRemove={removable ? without('words', w) : undefined} />)}
        </ul>
        {/* A comparison was chosen to match the old period, so it goes with it. */}
        <select value={filter.period} aria-label="Period" onChange={e => onChange({ ...filter, period: e.target.value, compare: '' })}
          className="min-h-8 pointer-coarse:min-h-11 max-w-full px-2 rounded-lg border border-gray-300 bg-white text-base sm:text-sm text-gray-700">
          {periodOptions(filter.period).map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </div>
    </div>
  );
}

function Answer({ answer, filter, onChange }) {
  const formatAmount = useFormatAmount();
  const sentence = useRef(null);
  const comparison = describeComparison(answer, formatAmount);
  const note = partialNote(answer);
  const change = (next) => {
    // A removed chip takes its button along.
    if (next.period === filter.period) sentence.current?.focus();
    onChange(next);
  };

  return (
    <div className="mt-5 pt-5 border-t border-gray-100 space-y-5 animate-fade-in">
      <div>
        <p ref={sentence} tabIndex={-1} className="outline-none text-lg font-semibold text-gray-900 leading-snug tabular-nums break-words">{answerSentence(answer, formatAmount)}</p>
        <p className="text-xs text-gray-500 mt-1">{answer.value === null ? searchedSentence(answer) : formatPeriod(answer.period)}</p>
      </div>

      {comparison && <Comparison comparison={comparison} />}

      <Reading filter={filter} onChange={change} />

      {answer.categories.length > 1 && (
        <div>
          <Heading>By category</Heading>
          <Rows rows={answer.categories.map(c => ({ key: c.name, title: cap(c.name), detail: entriesLabel(c.count), amount: formatAmount(c.total) }))} />
        </div>
      )}

      {answer.entries.length > 0 && (
        <div>
          <Heading>Entries behind it</Heading>
          {note && <p className="text-xs text-gray-500 mt-0.5">{note}</p>}
          <Rows rows={answer.entries.map(e => ({
            key: e._id, title: e.description || cap(e.category), detail: `${cap(e.category)}, ${formatDay(e.time, { year: true })}`, amount: formatAmount(e.amount),
          }))} />
        </div>
      )}
    </div>
  );
}

/** Ask a question about your own entries. Renders nothing on a server without AI. */
export default function AskMoney() {
  const formatAmount = useFormatAmount();
  const [status, setStatus] = useState(null);
  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(null);
  const [result, setResult] = useState(null);
  const [correction, setCorrection] = useState(null); // the filter being answered now
  const [error, setError] = useState('');
  const [news, setNews] = useState('');
  const field = useRef(null);
  const latest = useRef(0);

  useEffect(() => { getAiStatus().then(res => setStatus(res.data)).catch(() => setStatus(null)); }, []);

  // The homepage link lands here before the field exists.
  const ready = Boolean(status?.available && status.enabled);
  useEffect(() => { if (ready && window.location.hash === `#${FIELD}`) field.current?.focus(); }, [ready]);

  if (!status?.available) return null;

  // Only the newest request may change the screen.
  const run = async (request) => {
    const turn = ++latest.current;
    setError('');
    try {
      const { data } = await request();
      if (turn !== latest.current) return;
      setResult(data);
      setStatus(prev => ({ ...prev, limit: data.limit, left: data.left }));
      setNews(data.answer ? answerSentence(data.answer, formatAmount) : "I can't answer that one.");
    } catch (e) {
      if (turn !== latest.current) return;
      setError(e.message || 'Something went wrong. Please try again.');
      setNews('');
      if (e.code === 'AI_LIMIT') setStatus(prev => ({ ...prev, left: 0 }));
    }
    setAsking(null);
    setCorrection(null);
  };

  const ask = (event) => {
    event.preventDefault();
    const text = question.trim();
    if (asking || !text) return;
    setAsking(text); setResult(null); setCorrection(null);
    setNews('Working out your question');
    run(() => askMoney(text));
  };

  const correct = (filter) => {
    setCorrection(filter);
    setNews('Updating the answer');
    run(() => answerFilter(filter));
  };

  return (
    <section aria-labelledby="ask-title" className="bg-white rounded-2xl border border-gray-200 shadow-sm p-4 sm:px-5 mb-6">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <h2 id="ask-title" className="text-base font-bold text-gray-900">Ask your money a question</h2>
        {status.enabled && status.limit !== null && (
          <p className="text-xs text-gray-500 tabular-nums">{status.left} of {status.limit} questions left today{status.left === 0 && '. They come back tomorrow.'}</p>
        )}
      </div>
      {!status.enabled ? (
        <p className="mt-1 text-sm text-gray-600 leading-relaxed">
          Ask in your own words what you spent, when, or how often. It is off until you <Link href="/settings" className="font-medium text-teal-700 hover:underline">turn it on in Settings</Link>.
        </p>
      ) : (
        <>
          <form onSubmit={ask} className="mt-2.5">
            <label htmlFor={FIELD} className="sr-only">Your question</label>
            <div className="flex items-stretch gap-2">
              <input ref={field} id={FIELD} value={question} onChange={e => setQuestion(e.target.value)} required minLength={3} maxLength={200} autoComplete="off"
                className="min-w-0 flex-1 px-3.5 py-2.5 rounded-xl border border-gray-300 text-base sm:text-sm bg-white focus:outline-none focus:ring-2 focus:ring-teal-500" />
              <button type="submit" aria-disabled={!!asking} className="px-5 py-2.5 rounded-xl bg-teal-600 text-white text-sm font-semibold hover:bg-teal-700 transition-colors">Ask</button>
            </div>
          </form>

          <p role="status" className="sr-only">{news}</p>
          {error && <p role="alert" className="text-sm text-red-600 mt-4">{error}</p>}

          {asking ? <Waiting question={asking} />
            : result?.answer ? <Answer answer={result.answer} filter={correction ?? result.answer.filter} onChange={correct} />
            : (
              <>
                {result && (
                  <p className="mt-4 text-sm text-gray-700 leading-relaxed">
                    <span className="font-semibold text-gray-900">I can&apos;t answer that one.</span> I can add up, count, average or compare your own entries, or find the biggest, the latest or the top category.
                  </p>
                )}
                {/* One row that scrolls sideways on a phone, so the card stays short. */}
                <ul aria-label="Example questions" className="-mx-4 px-4 sm:mx-0 sm:px-0 py-1 mt-1.5 flex sm:flex-wrap gap-2 overflow-x-auto sm:overflow-visible">
                  {EXAMPLES.map(text => (
                    <li key={text} className="shrink-0">
                      <button type="button" onClick={() => { setQuestion(text); field.current?.focus(); }}
                        className="px-3 py-1.5 pointer-coarse:min-h-11 rounded-xl border border-gray-200 text-xs text-gray-700 hover:bg-gray-50">{text}</button>
                    </li>
                  ))}
                </ul>
              </>
            )}
        </>
      )}
    </section>
  );
}
