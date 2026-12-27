'use client';
import { useState, useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import useEscape from '@/components/useEscape';

// `fixed` portals the bubble at position:fixed — needed inside any overflow:auto container.
export default function Tooltip({ text, trigger, position = 'top', align = 'center', fixed: useFixed = false }) {
  const [show, setShow] = useState(false);
  const [rect, setRect] = useState(null);
  const ref    = useRef(null);
  const btnRef = useRef(null);
  const id     = useId();
  // Read on press, because Safari calls the click after a tap a mouse click.
  const byMouse = useRef(false);

  useEffect(() => {
    if (!show) return;
    const handler = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setShow(false);
    };
    document.addEventListener('pointerdown', handler);
    return () => document.removeEventListener('pointerdown', handler);
  }, [show]);

  // No opener: a hovered tip never had focus, so Escape must not move it.
  useEscape(show, () => setShow(false));

  const measure = () => {
    if (useFixed && btnRef.current) setRect(btnRef.current.getBoundingClientRect());
  };

  const open = () => { measure(); setShow(true); };
  const isMouse = (e) => e.nativeEvent.pointerType === 'mouse';

  const isTop = position !== 'bottom';
  const gap   = isTop ? 'mb-2' : 'mt-2';
  const side  = isTop ? 'bottom-full' : 'top-full';

  const bubbleCls =
    align === 'right'  ? `${side} right-0 ${gap}` :
    align === 'left'   ? `${side} left-0 ${gap}` :
                         `${side} left-1/2 -translate-x-1/2 ${gap}`;

  const arrowAlign =
    align === 'right'  ? 'right-2' :
    align === 'left'   ? 'left-2' :
                         'left-1/2 -translate-x-1/2';

  const arrowCls = isTop
    ? `absolute top-full ${arrowAlign} border-[5px] border-transparent border-t-gray-900`
    : `absolute bottom-full ${arrowAlign} border-[5px] border-transparent border-b-gray-900`;

  const fixedStyle = (useFixed && rect) ? (() => {
    const style = { position: 'fixed', zIndex: 9999, width: '14rem' };
    if (isTop) {
      style.bottom = `${window.innerHeight - rect.top + 8}px`;
    } else {
      style.top = `${rect.bottom + 8}px`;
    }
    const bubbleW = 224 + 8; // 14rem = 224px + 8px margin
    if (align === 'right') {
      const r = window.innerWidth - rect.right;
      style.right = `${Math.max(8, r)}px`;
    } else if (align === 'left') {
      style.left = `${Math.min(rect.left, window.innerWidth - bubbleW)}px`;
    } else {
      const center = rect.left + rect.width / 2;
      const clamped = Math.min(Math.max(center, bubbleW / 2 + 8), window.innerWidth - bubbleW / 2 - 8);
      style.left  = `${clamped}px`;
      style.transform = 'translateX(-50%)';
    }
    return style;
  })() : null;

  const bubbleBody = (
    <>
      {text}
      <span className={arrowCls} />
    </>
  );

  return (
    <span ref={ref} className="relative inline-flex items-center">
      <button
        ref={btnRef}
        type="button"
        onPointerEnter={(e) => { if (isMouse(e)) open(); }}
        onPointerLeave={(e) => { if (isMouse(e)) setShow(false); }}
        onPointerDown={(e) => { byMouse.current = isMouse(e); }}
        onClick={() => {
          if (show && !byMouse.current) setShow(false); else open();
          byMouse.current = false;
        }}
        // A tap also focuses the button, so only keyboard focus may open the tip.
        onFocus={(e) => { if (e.target.matches(':focus-visible')) open(); }}
        onBlur={() => setShow(false)}
        aria-label="More info"
        aria-describedby={show ? id : undefined}
        className="relative rounded-full outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-1 pointer-coarse:after:absolute pointer-coarse:after:-inset-3"
      >
        {trigger ?? (
          <span className="w-3.5 h-3.5 rounded-full bg-gray-200 text-gray-600 text-[9px] font-bold flex items-center justify-center hover:bg-gray-300 transition-colors leading-none select-none">
            ?
          </span>
        )}
      </button>

      {/* Default: absolute positioning */}
      {show && !useFixed && (
        <span role="tooltip" id={id} className={`absolute ${bubbleCls} w-56 bg-gray-900 text-white text-xs rounded-xl px-3 py-2.5 leading-relaxed shadow-xl z-50 pointer-events-none whitespace-normal`}>
          {bubbleBody}
        </span>
      )}

      {/* Fixed: portal to <body> to escape overflow containers */}
      {show && useFixed && fixedStyle && typeof document !== 'undefined' && createPortal(
        <span
          role="tooltip"
          id={id}
          style={fixedStyle}
          className="bg-gray-900 text-white text-xs rounded-xl px-3 py-2.5 leading-relaxed shadow-xl pointer-events-none whitespace-normal"
        >
          {bubbleBody}
        </span>,
        document.body,
      )}
    </span>
  );
}
