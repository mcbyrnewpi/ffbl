// Pure part of useLeaveGuard: which clicks leave the current view. Kept apart so it can be tested
// without a browser.

export type GuardedClick = { button: number; modifier: boolean } & ({ kind: 'link'; href: string; target: string | null; download: boolean } | { kind: 'view' });

export function isLeavingClick(click: GuardedClick, currentUrl: string): boolean {
  if (click.button !== 0 || click.modifier) return false;
  if (click.kind === 'view') return true;
  if (click.download || (click.target && click.target !== '_self')) return false;
  const here = new URL(currentUrl);
  const there = new URL(click.href, here);
  return !(there.origin === here.origin && there.pathname === here.pathname && there.search === here.search && there.hash !== '');
}
