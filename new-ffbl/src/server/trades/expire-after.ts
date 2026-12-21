import { after } from 'next/server';
import { expireStaleTrades } from './transaction';

/**
 * Expire overdue offers once this page has been sent, so nobody waits for it (decided
 * 2026-12-18). The root layout covers full page loads; moving between pages doesn't
 * render it again, so the trade pages call this too.
 */
export function expireTradesAfterResponse() {
  // Static pages run after() during the build, which has no business changing trades.
  if (process.env.NEXT_PHASE === 'phase-production-build') return;
  after(async () => {
    try {
      await expireStaleTrades();
    } catch (err) {
      console.error('Could not expire overdue trades:', err);
    }
  });
}
