import Link from 'next/link';
import { FACTS, LEGAL_DRAFT, PLACEHOLDERS } from '@/lib/site';

/** A confirmed fact, or its placeholder. @param {{ name: keyof typeof FACTS }} props */
export function Fact({ name }) {
  const value = FACTS[name];
  if (!value) return <mark className="rounded bg-amber-100 px-1 text-amber-800">{PLACEHOLDERS[name]}</mark>;
  return name === 'email' ? <a href={`mailto:${value}`}>{value}</a> : value;
}

export function PageHead({ title, intro, note }) {
  return (
    <header className="max-w-2xl">
      <h1 className="rise text-3xl sm:text-5xl font-black tracking-tight text-gray-900 text-balance">{title}</h1>
      <p className="rise mt-5 text-lg leading-8 text-gray-600 text-pretty" style={{ animationDelay: '60ms' }}>{intro}</p>
      {note && <p className="rise mt-3 text-sm text-gray-500" style={{ animationDelay: '120ms' }}>{note}</p>}
    </header>
  );
}

export function Rows({ items }) {
  return (
    <ul className="border-t border-gray-200">
      {items.map(([name, text]) => (
        <li key={name} className="grid gap-1 border-b border-gray-200 py-3 sm:grid-cols-[13rem_1fr] sm:gap-6">
          <strong>{name}</strong>
          <span>{text}</span>
        </li>
      ))}
    </ul>
  );
}

function Contents({ sections }) {
  return (
    <ul className="space-y-1 text-sm">
      {sections.map(({ id, title }) => (
        <li key={id}>
          <a href={`#${id}`} className="block rounded-lg px-3 py-1.5 text-gray-600 hover:bg-gray-100 hover:text-gray-900 transition-colors">{title}</a>
        </li>
      ))}
    </ul>
  );
}

/** A long text page: contents beside it on a wide screen, folded above it on a phone. */
export function Doc({ title, intro, updated, legal, sections }) {
  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-12 sm:py-20">
      <PageHead title={title} intro={intro} note={`Last updated: ${updated}`} />
      {legal && LEGAL_DRAFT && (
        <p role="note" className="mt-8 max-w-2xl rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-800">
          <strong>Draft, not in force yet.</strong> The highlighted details still have to be confirmed.
        </p>
      )}
      <div className="mt-10 sm:mt-14 lg:grid lg:grid-cols-[14rem_minmax(0,42rem)] lg:gap-16">
        <nav aria-label="On this page" className="hidden lg:block">
          <div className="sticky top-20 -ml-3 max-h-[calc(100vh-6rem)] overflow-y-auto"><Contents sections={sections} /></div>
        </nav>
        <details className="fold lg:hidden mb-10 rounded-xl border border-gray-200">
          <summary className="flex items-center justify-between px-4 py-3 text-sm font-semibold text-gray-900">On this page</summary>
          <div><nav aria-label="On this page" className="px-1 pb-3"><Contents sections={sections} /></nav></div>
        </details>
        <div className="space-y-12">
          {sections.map(({ id, title: heading, body }) => (
            <section key={id} id={id} className="scroll-mt-20">
              <h2 className="mb-4 text-xl sm:text-2xl font-bold tracking-tight text-gray-900">{heading}</h2>
              <div className="doc-text">{body}</div>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}

export function NextLinks({ items }) {
  return (
    <ul className="grid gap-4 sm:grid-cols-3">
      {items.map(({ href, title, text }) => (
        <li key={href}>
          <Link href={href} className="block h-full rounded-2xl border border-gray-200 p-5 transition duration-200 hover:-translate-y-0.5 hover:border-teal-300 hover:shadow-md active:translate-y-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-600">
            <span className="block font-semibold text-gray-900">{title}</span>
            <span className="mt-1 block text-sm leading-6 text-gray-600">{text}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
