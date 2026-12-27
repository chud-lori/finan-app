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
      await updatePreferences({ aiEnabled: enabled });
      if (enabled) toast('AI is on. Try it in Insights.');
      else toast('AI is off. Saved groups are removed.', 'info');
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
          <p id="ai-switch-label" className="text-sm font-medium text-gray-800">See what is inside a category</p>
          <p id="ai-switch-help" className="text-xs text-gray-500 mt-1 leading-relaxed">
            AI sorts the entries in a category into groups, such as groceries and delivery. You choose when, from Insights.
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
          In <Link href="/insights" className="text-teal-600 font-medium hover:underline">Insights</Link>, find Where It&apos;s Going and press See inside on a category.
        </p>
      )}
      <p className="text-xs text-gray-500 mt-3 leading-relaxed">
        When you use it, the category name, the descriptions in it and your group names go to Cloudflare. Amounts, dates, your name and your email do not.
        Numbers and email addresses inside a description are hidden first, but a person&apos;s name is sent.
        Cloudflare says it does not keep the text or train AI on it. <Link href="/privacy" className="text-teal-600 font-medium hover:underline">Privacy policy</Link>
      </p>
      <p className="text-xs text-gray-500 mt-2">
        {status.limit === null ? 'No daily limit on your account.' : `${status.left} of ${status.limit} requests left today.`} Turning it off removes the saved groups.
      </p>
      {error && <p role="alert" className="text-xs text-red-600 mt-2">{error}</p>}
    </Card>
  );
}
