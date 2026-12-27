'use client';
import { createContext, useCallback, useContext, useLayoutEffect, useRef, useState } from 'react';

const ToastCtx = createContext(null);
const ToastListCtx = createContext(null);

let _id = 0;

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const [openDialogs, setOpenDialogs] = useState(0);
  const timers = useRef({});

  const dismiss = useCallback((id) => {
    setToasts(prev => prev.filter(t => t.id !== id));
    clearTimeout(timers.current[id]);
  }, []);

  const toast = useCallback((message, type = 'success', duration = 3500) => {
    const id = ++_id;
    setToasts(prev => [...prev, { id, message, type }]);
    timers.current[id] = setTimeout(() => dismiss(id), duration);
    return id;
  }, [dismiss]);

  return (
    <ToastCtx.Provider value={toast}>
      <ToastListCtx.Provider value={{ toasts, dismiss, setOpenDialogs }}>
        {children}
      </ToastListCtx.Provider>
      <ToastContainer toasts={openDialogs ? [] : toasts} onDismiss={dismiss} />
    </ToastCtx.Provider>
  );
}

/** Shows the messages inside an open dialog, because everything behind it is covered and inert. */
export function DialogToasts() {
  const { toasts, dismiss, setOpenDialogs } = useContext(ToastListCtx);
  useLayoutEffect(() => {
    setOpenDialogs(n => n + 1);
    return () => setOpenDialogs(n => n - 1);
  }, [setOpenDialogs]);
  return <ToastContainer toasts={toasts} onDismiss={dismiss} />;
}

export function useToast() {
  const ctx = useContext(ToastCtx);
  if (!ctx) throw new Error('useToast must be used inside ToastProvider');
  return ctx;
}

const STYLES = {
  success: 'bg-teal-600 text-white',
  error:   'bg-red-600 text-white',
  info:    'bg-gray-800 text-white',
  warning: 'bg-amber-700 text-white',
};

const ICONS = {
  success: (
    <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
    </svg>
  ),
  error: (
    <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
    </svg>
  ),
  info: (
    <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
    </svg>
  ),
  warning: (
    <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
    </svg>
  ),
};

function ToastContainer({ toasts, onDismiss }) {
  // Always mounted: a screen reader only announces changes inside a live region it already knows.
  return (
    <div role="status" aria-atomic="false" data-toasts
      className="fixed inset-x-4 sm:left-auto sm:w-full sm:max-w-sm bottom-[calc(6rem+env(safe-area-inset-bottom))] md:bottom-4 z-[9999] flex flex-col gap-2 pointer-events-none">
      {toasts.map(t => (
        <div
          key={t.id}
          className={`flex items-center gap-3 px-4 py-3 rounded-xl shadow-lg text-sm font-medium pointer-events-auto animate-fade-in ${STYLES[t.type] ?? STYLES.info}`}
        >
          {ICONS[t.type] ?? ICONS.info}
          <span className="flex-1">{t.message}</span>
          <button
            onClick={() => onDismiss(t.id)}
            className="opacity-70 hover:opacity-100 transition-opacity ml-1 shrink-0"
            aria-label="Dismiss"
          >
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
      ))}
    </div>
  );
}
