'use client';
import { useEffect } from 'react';

/** While `open`, Escape calls `close` and puts focus back on `openerRef` when there is one. */
export default function useEscape(open, close, openerRef) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e) => {
      if (e.key !== 'Escape') return;
      close();
      openerRef?.current?.focus();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, close, openerRef]);
}
