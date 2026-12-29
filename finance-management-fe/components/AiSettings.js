'use client';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Card } from '@/components/SectionCard';
import LoadFailed from '@/components/LoadFailed';
import { useToast } from '@/components/ToastContext';
import { getAiStatus, updatePreferences } from '@/lib/api';

/** The switch for AI features. Renders nothing on a server without them. */
export default function AiSettings() {
  const toast = useToast();
  const [status, setStatus] = useState(null);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(() => {
    setFailed(false);
    return getAiStatus()
      .then(res => setStatus(res.data))
      // A 404 is a server from before this feature.
      .catch(e => { if (e.status !== 404) setFailed(true); });
  }, []);

  useEffect(() => { load(); }, [load]);

  const toggle = async () => {
    const enabled = !status.enabled;
    setSaving(true); setError('');
    try {
      await updatePreferences({ aiQuestions: enabled });
      if (enabled) toast('AI is on. Ask a question in Insights.');
      else toast('AI is off.', 'info');
      await load();
    } catch (e) {
      setError(e.message || 'Could not save this setting');
    } finally {
      setSaving(false);
    }
  };

  if (failed) return <Card title="AI features"><LoadFailed what="your AI setting" onRetry={load} /></Card>;
  if (!status?.available) return null;

  return (
    <Card title="AI features" subtitle={status.enabled ? 'On' : 'Off unless you turn it on'}>
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p id="ai-switch-label" className="text-sm font-medium text-gray-800">Ask questions about your money</p>
          <p id="ai-switch-help" className="text-xs text-gray-500 mt-1 leading-relaxed">
            Ask in your own words, such as what your car cost in the last 3 months. AI works out what to look for, and the app adds up your entries.
            AI also picks a category when you add an entry in one line and the app does not know the words.
          </p>
        </div>
        <button type="button" role="switch" aria-checked={status.enabled} aria-labelledby="ai-switch-label" aria-describedby="ai-switch-help"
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
        When you ask, the question, your category names and today&apos;s date go to Cloudflare. Your entries, their descriptions and amounts, your name and your email do not, unless you type them into the question.
        Email addresses and long numbers in a question are hidden first.
        Cloudflare says it does not keep the text or train AI on it. <Link href="/privacy" className="text-teal-600 font-medium hover:underline">Privacy policy</Link>
      </p>
      <p className="text-xs text-gray-500 mt-2 leading-relaxed">
        When AI picks a category, the description you typed and your category names go to Cloudflare. Digits, email addresses, and common number and currency words in English and Indonesian are taken out first. The rest of the description is sent as you typed it.
      </p>
      <p className="text-xs text-gray-500 mt-2">
        {status.limit === null ? 'No daily limit on your account.' : `${status.left} of ${status.limit} questions left today. A category picked by AI counts as one.`}
      </p>
      {error && <p role="alert" className="text-xs text-red-600 mt-2">{error}</p>}
    </Card>
  );
}
