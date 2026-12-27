'use client';
import { useState } from 'react';
import { logout } from '@/lib/api';
import { clearSession } from '@/lib/clearSession';
import { inTime } from '@/lib/inTime';
import { useToast } from '@/components/ToastContext';

/** Logs out, and stays on the page with a message when the server did not confirm it. */
export const useLogout = () => {
  const toast = useToast();
  const [leaving, setLeaving] = useState(false);

  const leave = async () => {
    setLeaving(true);
    try {
      await inTime(logout(), 15_000);
    } catch (err) {
      // Refused means the session had already ended. Anything else may have left it open.
      if (err.status !== 401 && err.status !== 403) {
        setLeaving(false);
        toast('Could not log out, so you are still signed in. Check your connection and try again.', 'error', 8000);
        return;
      }
    }
    clearSession();
  };

  return { leaving, leave };
};
