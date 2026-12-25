'use client';
import { useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { unsubscribeEmails } from '@/lib/api';

export default function UnsubscribePage() {
  const [step, setStep] = useState('ask');
  const [message, setMessage] = useState('');

  const confirm = async () => {
    setStep('sending');
    try {
      await unsubscribeEmails(new URLSearchParams(window.location.search).get('token') || '');
      setStep('done');
    } catch (error) {
      setMessage(error.status === 400
        ? 'This link is not valid. Sign in and turn off news emails in your Profile preferences instead.'
        : 'That did not work. Check your connection and try again.');
      setStep('ask');
    }
  };

  return (
    <main className="min-h-dvh max-w-md mx-auto px-6 flex flex-col justify-center">
      <Link href="/" className="inline-flex self-start mb-8">
        <Image src="/logo.png" alt="Finan App" width={160} height={85} className="h-10 w-auto" />
      </Link>
      {step === 'done' ? (
        <div role="status">
          <h1 className="text-2xl font-extrabold text-gray-900">You are unsubscribed</h1>
          <p className="mt-2 text-gray-600">We will not send you news emails. You can turn them back on in your Profile preferences.</p>
        </div>
      ) : (
        <>
          <h1 className="text-2xl font-extrabold text-gray-900">Stop news emails?</h1>
          <p className="mt-2 text-gray-600">You will still get emails about your account, such as password resets, and the monthly report if you turned it on.</p>
          <button
            type="button"
            onClick={confirm}
            disabled={step === 'sending'}
            className="self-start mt-6 min-h-11 px-5 rounded-xl bg-teal-700 text-white text-sm font-semibold hover:bg-teal-800 disabled:opacity-60 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-teal-700"
          >
            {step === 'sending' ? 'Unsubscribing' : 'Unsubscribe'}
          </button>
          <p role="alert" className="mt-4 text-sm text-red-700 empty:hidden">{message}</p>
        </>
      )}
    </main>
  );
}
