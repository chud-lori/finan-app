'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Card } from '@/components/SectionCard';
import LoadFailed from '@/components/LoadFailed';
import { useToast } from '@/components/ToastContext';
import { getAiStatus, updatePreferences } from '@/lib/api';

/** The one switch for Finan AI. Renders nothing on a server without it. */
export default function AiSettings() {
  const toast = useToast();
  const [status, setStatus] = useState(null);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const switchRef = useRef(null);

  const load = useCallback(() => {
    setFailed(false);
    return getAiStatus()
      .then(res => setStatus(res.data))
      // A 404 is a server from before this feature.
      .catch(e => { if (e.status !== 404) setFailed(true); });
  }, []);

  useEffect(() => { load(); }, [load]);

  // The link on Profile lands here before the switch exists.
  const ready = Boolean(status?.available);
  useEffect(() => { if (ready && window.location.hash === '#finan-ai') switchRef.current?.focus(); }, [ready]);

  const toggle = async () => {
    const enabled = !status.enabled;
    setSaving(true); setError('');
    try {
      await updatePreferences({ aiQuestions: enabled });
      if (enabled) toast('Finan AI is on. Ask a question in Insights.');
      else toast('Finan AI is off.', 'info');
      await load();
    } catch (e) {
      setError(e.message || 'Could not save this setting');
    } finally {
      setSaving(false);
    }
  };

  if (failed) return <Card title="Finan AI"><LoadFailed what="your Finan AI setting" onRetry={load} /></Card>;
  if (!status?.available) return null;

  return (
    <Card title="Finan AI" subtitle={status.enabled ? 'On' : 'Off unless you turn it on'}>
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p id="ai-switch-label" className="text-sm font-medium text-gray-800">Use Finan AI</p>
          <p id="ai-switch-help" className="text-xs text-gray-500 mt-1 leading-relaxed">
            An advanced AI that understands your own words. Ask it what your car cost in the last 3 months, or type an entry in one line and it picks the category when the app does not know the words.
          </p>
        </div>
        <button ref={switchRef} type="button" role="switch" aria-checked={status.enabled} aria-labelledby="ai-switch-label" aria-describedby="ai-switch-help"
          onClick={toggle} disabled={saving}
          className="relative shrink-0 w-11 h-6 rounded-full bg-gray-400 aria-checked:bg-teal-600 transition-colors disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-600 pointer-coarse:after:absolute pointer-coarse:after:-inset-3">
          <span className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow-sm transition-transform ${status.enabled ? 'translate-x-5' : ''}`} />
        </button>
      </div>
      {status.enabled && (
        <p className="text-xs text-gray-700 mt-3 leading-relaxed">
          In <Link href="/insights" className="text-teal-600 font-medium hover:underline">Insights</Link>, type your question at the top of the page.
        </p>
      )}
      <p className="text-xs text-gray-500 mt-3 leading-relaxed">
        The forecasts, alerts and trends in Insights do not use Finan AI. The app calculates them from your entries, so they work with this on or off.
      </p>
      <p className="text-xs text-gray-500 mt-3 leading-relaxed">
        <span className="font-medium text-gray-700">What it receives.</span> For a question: the question, your category names and today&apos;s date, with email addresses and long numbers hidden.
        For a category: the description you typed and your category names, with digits, email addresses and common currency words taken out.
        It never receives your saved entries, and gets your name, email or amounts only if you type them.
        Our AI provider says it does not keep the text or train AI on it. <Link href="/privacy" className="text-teal-600 font-medium hover:underline">Privacy policy</Link>
      </p>
      <p className="text-xs text-gray-500 mt-2">
        {status.limit === null ? 'No daily limit on your account.' : `${status.left} of ${status.limit} questions left today. A category it picks counts as one.`}
      </p>
      {error && <p role="alert" className="text-xs text-red-600 mt-2">{error}</p>}
    </Card>
  );
}
