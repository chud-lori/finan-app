'use client';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { DialogToasts } from '@/components/ToastContext';

// Longer than the gap between the taps of a double tap.
const HOLD_MS = 600;

/** Native modal dialog. Mount it to open it, unmount it to close it. */
export default function Dialog({ onClose, busy = false, closeOnBackdrop = false, className = '', children, ...props }) {
  const ref = useRef(null);
  // The second tap of a double tap on the opener lands here, so taps do nothing until they pause.
  const [lastTap, setLastTap] = useState(0);
  const [held, setHeld] = useState(true);

  useEffect(() => {
    const timer = setTimeout(() => setHeld(false), HOLD_MS);
    return () => clearTimeout(timer);
  }, [lastTap]);

  // A layout effect closes it while it is still in the page, so focus returns to the control that opened it.
  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return (
    <dialog
      ref={ref}
      onCancel={(e) => { e.preventDefault(); if (!busy) onClose(); }}
      // Chrome closes the dialog on a second Escape even when the first was refused.
      onClose={() => {
        if (!ref.current || ref.current.open) return;
        if (busy) ref.current.showModal(); else onClose();
      }}
      onPointerDown={(e) => { if (held) setLastTap(e.timeStamp); }}
      onClick={(e) => { if (closeOnBackdrop && !busy && !held && e.target === ref.current) onClose(); }}
      className={`mx-auto w-[calc(100%-2rem)] bg-white rounded-2xl shadow-xl touch-manipulation ${held ? '*:pointer-events-none' : ''} ${className}`}
      {...props}
    >
      {children}
      <DialogToasts />
    </dialog>
  );
}
