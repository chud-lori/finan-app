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
      className="flex md:inline-flex items-center justify-between gap-2 mb-6 px-3.5 py-2 min-h-11 bg-white rounded-2xl border border-gray-200 shadow-sm text-sm font-semibold text-gray-900 hover:bg-gray-50 transition-colors">
      Ask your money a question
      <svg aria-hidden="true" className="w-4 h-4 text-gray-500 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" /></svg>
    </Link>
  );
}
