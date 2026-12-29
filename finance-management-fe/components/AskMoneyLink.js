'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { getAiStatus } from '@/lib/api';

/** Opens the question field on Insights. Only for people who turned questions on. */
export default function AskMoneyLink() {
  const [on, setOn] = useState(false);
  useEffect(() => { getAiStatus().then(res => setOn(Boolean(res.data?.available && res.data.enabled))).catch(() => {}); }, []);
  if (!on) return null;
  return (
    <Link href="/insights#ask-question"
      className="flex items-center gap-3 mb-6 p-3 sm:p-4 bg-white rounded-2xl border border-gray-200 shadow-sm hover:border-teal-500 active:bg-gray-50 transition-colors">
      <span className="w-9 h-9 rounded-xl bg-teal-50 dark:bg-teal-950/40 flex items-center justify-center shrink-0">
        <svg aria-hidden="true" className="w-5 h-5 text-teal-600 dark:text-teal-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 10h8M8 14h5M5 4h14a2 2 0 012 2v10a2 2 0 01-2 2h-7l-5 4v-4H5a2 2 0 01-2-2V6a2 2 0 012-2z" /></svg>
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-gray-900">Ask your money a question</span>
        <span className="block mt-0.5 text-sm text-gray-600">Like &quot;What was my biggest expense this year?&quot;</span>
      </span>
      <svg aria-hidden="true" className="w-4 h-4 text-gray-500 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" /></svg>
    </Link>
  );
}
