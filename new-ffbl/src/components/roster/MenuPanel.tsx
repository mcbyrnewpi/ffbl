// The open panel of a roster menu, placed against its button. The menus sit in narrow cards
// and near screen edges, so it shifts sideways to stay on screen, and scrolls when it's long.
"use client";

import { useLayoutEffect, useRef, type ReactNode } from 'react';

const EDGE = 8;
/** Room for the sticky header on phones, above a menu that opens upwards. */
const HEADER = 76;
const MIN_HEIGHT = 200;

interface Props {
  align: 'left' | 'right';
  dropUp?: boolean;
  onClose: () => void;
  children: ReactNode;
}

export default function MenuPanel({ align, dropUp = false, onClose, children }: Props) {
  const ref = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const box = el.getBoundingClientRect();
    const overRight = box.right - (document.documentElement.clientWidth - EDGE);
    const shift = box.left < EDGE ? EDGE - box.left : overRight > 0 ? -overRight : 0;
    if (shift) el.style.transform = `translateX(${shift}px)`;
    if (dropUp) el.style.maxHeight = `${Math.max(MIN_HEIGHT, box.bottom - HEADER)}px`;
  }, [dropUp]);

  return (
    <>
      <div
        className="fixed inset-0 z-40"
        onClick={(e) => {
          e.stopPropagation();
          onClose();
        }}
      />
      <div
        ref={ref}
        className={`absolute w-64 max-h-[70vh] overflow-y-auto bg-white rounded-xl shadow-lg border border-slate-200 z-50 py-1 text-left ${
          align === 'left' ? 'left-0' : 'right-0'
        } ${dropUp ? 'bottom-full mb-2' : 'top-full mt-2'}`}
      >
        {children}
      </div>
    </>
  );
}
