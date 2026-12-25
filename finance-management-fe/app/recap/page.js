'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import AuthGuard from '@/components/AuthGuard';
import { useCurrency } from '@/components/CurrencyContext';
import RecapTextView from '@/components/recap/RecapTextView';
import StoryPlayer from '@/components/recap/StoryPlayer';
import { getYearRecap } from '@/lib/api';
import { formatCount } from '@/lib/format';
import { buildStory } from '@/lib/recap/story';
import { loadRecapFonts } from '@/lib/recapFonts';

const BTN = 'min-h-11 px-5 rounded-xl text-sm font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 dark:focus-visible:ring-teal-400';

function Message({ title, body, onRetry, onClose }) {
  return (
    <main className="min-h-dvh max-w-md mx-auto px-6 flex flex-col justify-center">
      <div role="status">
        <h1 className="text-2xl font-extrabold text-gray-900">{title}</h1>
        {body && <p className="mt-2 text-gray-600">{body}</p>}
      </div>
      <div className="flex flex-wrap gap-3 mt-6">
        {onRetry && (
          <button type="button" onClick={onRetry} className={`${BTN} bg-teal-700 text-white hover:bg-teal-800 focus-visible:ring-offset-2`}>Try again</button>
        )}
        <button type="button" onClick={onClose} className={`${BTN} border border-gray-300 text-gray-700 hover:bg-gray-100`}>Close</button>
      </div>
    </main>
  );
}

function YearRecap() {
  const router = useRouter();
  const { formatAmount, currency, numberFormat } = useCurrency();
  const [recap, setRecap] = useState(null);
  const [failed, setFailed] = useState(false);
  // null until the text view has been opened once, so the player knows to take focus back.
  const [asText, setAsText] = useState(null);

  const load = useCallback(() => {
    setFailed(false);
    getYearRecap()
      .then(({ data }) => {
        if (!data) throw new Error('Empty year recap');
        setRecap(data);
      })
      .catch(() => setFailed(true));
  }, []);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { loadRecapFonts(); }, []);

  const close = useCallback(() => {
    const from = new URLSearchParams(window.location.search).get('from');
    router.replace(from === 'profile' ? '/profile' : '/dashboard');
  }, [router]);

  useEffect(() => {
    const onKeyDown = (e) => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [close]);

  const [story, privateStory] = useMemo(() => {
    const format = { formatAmount, formatCount: count => formatCount(count, currency, numberFormat) };
    return [buildStory(recap, format), buildStory(recap, { ...format, amounts: false })];
  }, [recap, formatAmount, currency, numberFormat]);

  if (failed) {
    return (
      <Message
        title="Your year in review did not load"
        body="Check your connection and try again."
        onRetry={load}
        onClose={close}
      />
    );
  }
  if (!recap) return <Message title="Loading your year in review" onClose={close} />;
  if (!recap.available) {
    return <Message title="Your year in review is not ready yet" body={recap.reason} onClose={close} />;
  }
  if (!story) return <Message title="Your year in review is not ready yet" body="Try again in a few minutes." onRetry={load} onClose={close} />;
  if (asText) return <RecapTextView story={story} onClose={close} onPlay={() => setAsText(false)} />;
  return (
    <StoryPlayer
      key={`${recap.fingerprint} ${currency} ${numberFormat}`}
      story={story}
      privateStory={privateStory}
      returning={asText === false}
      onReadAsText={() => setAsText(true)}
      onClose={close}
    />
  );
}

export default function RecapPage() {
  return (
    <AuthGuard>
      <YearRecap />
    </AuthGuard>
  );
}
