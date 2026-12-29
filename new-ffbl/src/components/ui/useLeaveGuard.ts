// Ask before leaving with unsaved changes. Covers reloading or closing the tab (the browser's own
// prompt), in-app links, and anything marked data-leaves-view, such as the Commish Center tabs,
// which swap the view without changing the URL. The browser's Back button isn't covered.
'use client';

import { useEffect } from 'react';
import { isLeavingClick } from './leave-guard';

export function useLeaveGuard(dirty: boolean, message = 'You have unsaved changes. Leave without saving?') {
  useEffect(() => {
    if (!dirty) return;
    const onUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    // Capture on window runs before React's and Next's own click handlers, so a "Cancel" stops both.
    const onClick = (e: MouseEvent) => {
      const el = (e.target as Element | null)?.closest?.('a[href], [data-leaves-view]');
      if (!el) return;
      const base = { button: e.button, modifier: e.metaKey || e.ctrlKey || e.shiftKey || e.altKey };
      const click =
        el instanceof HTMLAnchorElement && !el.hasAttribute('data-leaves-view')
          ? { ...base, kind: 'link' as const, href: el.getAttribute('href') ?? '', target: el.getAttribute('target'), download: el.hasAttribute('download') }
          : { ...base, kind: 'view' as const };
      if (!isLeavingClick(click, window.location.href)) return;
      if (window.confirm(message)) return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('beforeunload', onUnload);
    window.addEventListener('click', onClick, true);
    return () => {
      window.removeEventListener('beforeunload', onUnload);
      window.removeEventListener('click', onClick, true);
    };
  }, [dirty, message]);
}
