'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';

export default function StartLink({ className }) {
  const [signedIn, setSignedIn] = useState(false);

  useEffect(() => {
    setSignedIn(!!localStorage.getItem('username'));
  }, []);

  return <Link href={signedIn ? '/dashboard' : '/register'} className={className}>{signedIn ? 'Go to dashboard' : 'Start for free'}</Link>;
}
