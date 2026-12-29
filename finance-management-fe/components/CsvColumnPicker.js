'use client';
import { useEffect, useId, useState } from 'react';
import { previewCsv } from '@/lib/api';
import { formatCurrency, formatDay, toTitleCase } from '@/lib/format';
import { useCurrency } from '@/components/CurrencyContext';

const CONTROL = 'w-full min-w-0 min-h-11 px-3 rounded-xl border border-gray-300 bg-white text-base sm:text-sm text-gray-700 focus:outline-none focus:ring-2 focus:ring-teal-500';
const LABEL = 'block mb-1 text-xs font-medium text-gray-600';

const LAYOUTS = [
  { value: 'sign',    label: 'One amount, with plus or minus' },
  { value: 'two',     label: 'Two columns, one for out and one for in' },
  { value: 'words',   label: 'One amount, and a column that says in or out' },
  { value: 'letters', label: 'One amount, with letters such as CR or DB' },
];
const FIELDS = {
  date: 'Date', description: 'Description', layout: 'Money in and out', amount: 'Amount', moneyOut: 'Money out', moneyIn: 'Money in',
  type: 'In or out', category: 'Category', currency: 'Currency', expenseCategory: 'Category for money out', incomeCategory: 'Category for money in',
  dateOrder: 'Date order', decimal: 'Thousands or decimals', minus: 'Plus or minus', blank: 'Rows that do not say in or out', years: 'Year', signCurrency: 'Currency of the amounts',
};
const LAYOUT_FIELDS = { sign: ['amount'], two: ['moneyOut', 'moneyIn'], words: ['amount', 'type'], letters: ['amount'] };
const MOST_RADIOS = 4;
const ORDER_NAMES = { dmy: 'Day first', mdy: 'Month first', ymd: 'Year first' };
const TYPE_NAMES = { expense: 'Money out', income: 'Money in' };

// An answer was about the cells of the old column, so a new column asks again.
const ANSWERS_ABOUT = {
  date: { dateOrder: null, years: null },
  layout: { decimal: null, minus: null, blank: null, signCurrency: null },
  amount: { decimal: null, minus: null, blank: null, signCurrency: null },
  moneyOut: { decimal: null, signCurrency: null }, moneyIn: { decimal: null, signCurrency: null },
  type: { blank: null },
  currency: { signCurrency: null },
};

const count = (n, one, many) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

const askFor = ({ field, example, detail }) => {
  const row = `"${example}"${detail ? ` for "${detail}"` : ''}`;
  if (field === 'dateOrder') return example ? `Which day is ${example}?` : 'How are the dates written?';
  if (field === 'decimal') return `How much is ${example}?`;
  if (field === 'years') return `The dates have no year, such as ${example}. Which year are they from?`;
  if (field === 'signCurrency') return `Which currency is ${example}?`;
  if (field === 'minus') return `${row} is`;
  return `${row} does not say in or out. It is`;
};
const answerText = ({ value, day, amount, type }, field) => {
  if (field === 'years') return value.replace('-', ' and ');
  if (field === 'signCurrency') return value.toUpperCase();
  if (field === 'dateOrder') return day ? `${formatDay(`${day}T00:00`, { year: true })} (${ORDER_NAMES[value].toLowerCase()})` : ORDER_NAMES[value];
  if (field === 'decimal') return Number.isInteger(amount) ? `${amount} (thousands)` : `${amount} (decimals)`;
  return TYPE_NAMES[type];
};

/** Lets the user say which column is which, one file at a time, and shows what the server will save. */
export default function CsvColumnPicker({ files, busy, error, onImport, onCancel }) {
  const [picks, setPicks] = useState(() => new Map());
  const [step, setStep] = useState(0);
  const file = files[step] ?? files[0];
  const last = step >= files.length - 1;

  const done = (columns) => {
    const next = new Map(picks).set(file, columns);
    setPicks(next);
    if (last) onImport(next);
    else setStep(step + 1);
  };

  return (
    <FileColumns key={`${file.name}-${file.lastModified}-${step}`} file={file} start={picks.get(file) ?? null}
      position={files.length > 1 ? `File ${step + 1} of ${files.length}` : ''} last={last} busy={busy} error={error}
      onDone={done} onBack={step > 0 ? () => setStep(step - 1) : onCancel} backText={step > 0 ? 'Back' : 'Cancel'} />
  );
}

function FileColumns({ file, start, position, last, busy, error, onDone, onBack, backText }) {
  const id = useId();
  const { numberFormat } = useCurrency();
  const [asked, setAsked] = useState({ columns: start }); // a new object asks the server again
  const [reply, setReply] = useState(null);
  const [failure, setFailure] = useState(null);

  useEffect(() => {
    const stop = new AbortController();
    // Waits a moment, because arrow keys step through every option of a closed select.
    const timer = setTimeout(() => {
      previewCsv(file, asked.columns, stop.signal)
        .then(res => setReply({ ...res.data, asked }))
        .catch(err => { if (!stop.signal.aborted) setFailure({ asked, message: err.message }); });
    }, asked.columns ? 250 : 0);
    return () => { clearTimeout(timer); stop.abort(); };
  }, [file, asked]);

  const columns = asked.columns ?? reply?.columns;
  const upToDate = reply?.asked === asked;
  const failed = failure?.asked === asked ? failure.message : '';
  const usable = upToDate && !reply.missing.length && reply.ready > 0;

  if (!columns) {
    return (
      <div className="mt-3 text-sm text-gray-600">
        {failed ? <Failure message={failed} onRetry={() => setAsked({ ...asked })} /> : <p role="status">Reading {file.name}</p>}
      </div>
    );
  }

  const shownFields = ['date', 'description', ...(LAYOUT_FIELDS[columns.layout] ?? []), 'category', 'currency'];
  const pick = (field, value) => {
    const taken = shownFields.find(other => other !== field && value !== null && columns[other] === value);
    setAsked({ columns: { ...columns, ...(taken && { [taken]: null, ...ANSWERS_ABOUT[taken] }), ...ANSWERS_ABOUT[field], [field]: value } });
  };
  const nameOf = (i) => {
    const example = reply.sample.map(row => row[i]).find(Boolean);
    return example ? `${reply.names[i]} (${example.slice(0, 30)})` : reply.names[i];
  };
  const columnSelect = (field, optional = false) => (
    <div key={field} className="min-w-0">
      <label htmlFor={`${id}-${field}`} className={LABEL}>{FIELDS[field]}{optional && ' (optional)'}</label>
      <select id={`${id}-${field}`} className={CONTROL} value={columns[field] ?? ''} required={!optional}
        onChange={e => pick(field, e.target.value === '' ? null : Number(e.target.value))}>
        <option value="">{optional ? 'Not in this file' : 'Choose a column'}</option>
        {reply.names.map((_, i) => <option key={i} value={i}>{nameOf(i)}</option>)}
      </select>
    </div>
  );
  const categorySelect = (field, type) => (
    <div key={field} className="min-w-0">
      <label htmlFor={`${id}-${field}`} className={LABEL}>{FIELDS[field]}</label>
      <select id={`${id}-${field}`} className={CONTROL} value={columns[field] ?? ''} required onChange={e => setAsked({ columns: { ...columns, [field]: e.target.value || null } })}>
        <option value="">Choose a category</option>
        {reply.categories.filter(c => c.type === type).map(c => <option key={c.name} value={c.name}>{toTitleCase(c.name)}</option>)}
      </select>
    </div>
  );

  return (
    <section aria-labelledby={`${id}-title`} className="mt-3 rounded-xl border border-gray-200 p-3 space-y-4">
      <div>
        {position && <p className="text-xs font-medium text-gray-500">{position}</p>}
        <h3 id={`${id}-title`} className="text-sm font-semibold text-gray-900 break-words">Choose the columns of {file.name}</h3>
        <p className="mt-0.5 text-xs text-gray-500">We do not know this file yet. Tell us which column is which.</p>
      </div>

      <div role="region" aria-label="First rows of the file" tabIndex={0} className="overflow-x-auto rounded-lg border border-gray-200">
        <table className="w-full text-xs">
          <thead>
            <tr className="bg-gray-50 border-b border-gray-100">
              {reply.names.map((name, i) => <th key={i} scope="col" className="px-3 py-1.5 text-left font-semibold text-gray-500 whitespace-nowrap">{name}</th>)}
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {reply.sample.map((row, ri) => (
              <tr key={ri}>
                {reply.names.map((_, ci) => <td key={ci} className="px-3 py-1.5 text-gray-700 max-w-[160px] truncate">{row[ci] ?? ''}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {columnSelect('date')}
        {columnSelect('description')}
        <div className="min-w-0 sm:col-span-2">
          <label htmlFor={`${id}-layout`} className={LABEL}>{FIELDS.layout}</label>
          <select id={`${id}-layout`} className={CONTROL} value={columns.layout ?? ''} required onChange={e => pick('layout', e.target.value || null)}>
            <option value="">Choose how the file shows it</option>
            {LAYOUTS.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
          </select>
        </div>
        {(LAYOUT_FIELDS[columns.layout] ?? []).map(field => columnSelect(field))}
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {columnSelect('category', true)}
        {columnSelect('currency', true)}
      </div>

      {reply.questions.map(question => (
        <fieldset key={question.field} className="min-w-0">
          <legend className="mb-1 text-sm font-medium text-gray-900 break-words">{askFor(question)}</legend>
          {question.sameForAll && <p className="mb-1.5 text-xs text-gray-500">No amount has a minus sign, so every row is read the same way. Is there a column that says in or out? Choose it above instead.</p>}
          {question.options.length > MOST_RADIOS ? (
            <select aria-label={askFor(question)} className={CONTROL} value={columns[question.field] ?? ''} required
              onChange={e => setAsked({ columns: { ...columns, [question.field]: e.target.value || null } })}>
              <option value="">Choose one</option>
              {question.options.map(option => <option key={option.value} value={option.value}>{answerText(option, question.field)}</option>)}
            </select>
          ) : <div className="flex flex-wrap gap-2">
            {question.options.map(option => (
              <label key={option.value} className="flex items-center gap-2 min-h-11 px-3 rounded-xl border border-gray-300 text-sm text-gray-700 cursor-pointer has-checked:border-teal-600 has-checked:bg-teal-50 dark:has-checked:bg-teal-900/40 has-focus-visible:ring-2 has-focus-visible:ring-teal-500">
                <input type="radio" name={`${id}-${question.field}`} className="accent-teal-600" checked={columns[question.field] === option.value}
                  onChange={() => setAsked({ columns: { ...columns, [question.field]: option.value } })} />
                {answerText(option, question.field)}
              </label>
            ))}
          </div>}
        </fieldset>
      ))}

      {reply.needsCategory && (
        <div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {categorySelect('expenseCategory', 'expense')}
            {categorySelect('incomeCategory', 'income')}
          </div>
          <p className="mt-1.5 text-xs text-gray-500">For rows without a category. A description you used before keeps its category.</p>
        </div>
      )}

      {failed ? <Failure message={failed} onRetry={() => setAsked({ ...asked })} /> : (
        <div aria-busy={!upToDate}>
          <p role="status" className="text-xs text-gray-600">
            {!upToDate ? 'Reading the file'
              : reply.missing.length ? `Still to choose: ${reply.missing.map(field => FIELDS[field].toLowerCase()).join(', ')}`
              : reply.ready ? `${count(reply.ready, 'entry', 'entries')} ready to import` : 'No row can be read with these choices'}
          </p>
          {upToDate && !reply.missing.length && <Result reply={reply} numberFormat={numberFormat} />}
        </div>
      )}

      {error && <p role="alert" className="text-sm text-red-600 break-words">{error}</p>}
      <div className="flex gap-2">
        <button type="button" onClick={onBack} disabled={busy}
          className="min-h-11 px-4 rounded-xl border border-gray-300 text-sm font-medium text-gray-700 hover:bg-gray-50">
          {backText}
        </button>
        <button type="button" onClick={() => onDone(reply.columns)} disabled={!usable || busy}
          className="flex-1 min-h-11 px-4 rounded-xl bg-teal-600 text-white text-sm font-semibold hover:bg-teal-700 disabled:opacity-50 disabled:cursor-not-allowed">
          {!last ? 'Next file' : usable && !position ? `Import ${count(reply.ready, 'entry', 'entries')}` : 'Import'}
        </button>
      </div>
    </section>
  );
}

function Failure({ message, onRetry }) {
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-2 text-sm text-red-600">
      <span className="min-w-0 break-words">{message}</span>
      <button type="button" onClick={onRetry} className="min-h-11 px-3 rounded-xl border border-gray-300 font-medium text-gray-700 hover:bg-gray-50">Try again</button>
    </div>
  );
}

// The rows as the server read them, never read again here.
function Result({ reply, numberFormat }) {
  const money = (amount, currency) => formatCurrency(amount, currency.toUpperCase(), numberFormat);
  const totals = (side) => Object.entries(side.totals).map(([currency, total]) => money(total, currency)).join(' + ');
  const leftOut = reply.failed - reply.errors.length;
  return (
    <div className="mt-2 space-y-2">
      {reply.rows.length > 0 && (
        <ul aria-label="What will be saved" className="rounded-lg border border-gray-200 divide-y divide-gray-100">
          {reply.rows.map(row => (
            <li key={row.rowNum} className="flex items-center justify-between gap-3 px-3 py-2">
              <span className="min-w-0">
                <span className="block text-sm text-gray-900 truncate">{row.description}</span>
                <span className="block text-xs text-gray-500 truncate">{formatDay(`${row.day}T00:00`, { year: true })}, {toTitleCase(row.category)}</span>
              </span>
              <span className={`shrink-0 text-sm font-semibold tabular-nums ${row.type === 'income' ? 'text-emerald-600' : 'text-rose-600'}`}>
                {row.type === 'income' ? '+' : '−'}{money(row.amount, row.currency)}
              </span>
            </li>
          ))}
        </ul>
      )}
      {reply.ready > 0 && (
        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-1 text-xs text-gray-600">
          {['expense', 'income'].map(type => (
            <div key={type} className="flex flex-wrap gap-x-1.5">
              <dt>{TYPE_NAMES[type]}:</dt>
              <dd className="font-semibold text-gray-900 tabular-nums">
                {reply[type].count ? `${totals(reply[type])} in ${count(reply[type].count, 'entry', 'entries')}` : 'none'}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {reply.failed > 0 && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
          <p className="font-semibold">{count(reply.failed, 'row', 'rows')} cannot be read and will be left out</p>
          <ul className="mt-1 space-y-0.5">
            {reply.errors.map(error => <li key={error} className="break-words">{error}</li>)}
            {leftOut > 0 && <li>and {leftOut.toLocaleString('en-US')} more</li>}
          </ul>
        </div>
      )}
    </div>
  );
}
