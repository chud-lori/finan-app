'use client';
import { useLayoutEffect, useRef } from 'react';

/** Native modal dialog. Mount it to open it, unmount it to close it. */
export default function Dialog({ onClose, busy = false, closeOnBackdrop = false, className = '', children, ...props }) {
  const ref = useRef(null);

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
      onClose={() => { if (ref.current && !ref.current.open) onClose(); }}
      onClick={(e) => { if (closeOnBackdrop && !busy && e.target === ref.current) onClose(); }}
      className={`mx-auto w-[calc(100%-2rem)] bg-white rounded-2xl shadow-xl ${className}`}
      {...props}
    >
      {children}
    </dialog>
  );
}
