import { describe, expect, it } from 'vitest';
import { tradeMediaRefusal } from './media-gate';

const NOW = new Date('2026-12-30T12:00:00Z');
const minutesAgo = (m: number) => new Date(NOW.getTime() - m * 60_000);

describe('tradeMediaRefusal', () => {
  it('runs the automatic write-up once, right after the trade completes', () => {
    expect(tradeMediaRefusal({ isManual: false, isCommish: false, trade: { aiAnalysis: null, closedAt: minutesAgo(1) } }, NOW)).toBeNull();
  });

  it('refuses a second automatic run, so the league email goes out once', () => {
    expect(tradeMediaRefusal({ isManual: false, isCommish: false, trade: { aiAnalysis: { x: 1 }, closedAt: minutesAgo(1) } }, NOW)?.status).toBe(409);
  });

  it('refuses an automatic run long after the trade', () => {
    expect(tradeMediaRefusal({ isManual: false, isCommish: false, trade: { aiAnalysis: null, closedAt: minutesAgo(11) } }, NOW)?.status).toBe(409);
    expect(tradeMediaRefusal({ isManual: false, isCommish: false, trade: { aiAnalysis: null, closedAt: null } }, NOW)?.status).toBe(409);
  });

  it('leaves Regenerate to the commissioner, any time', () => {
    expect(tradeMediaRefusal({ isManual: true, isCommish: false, trade: { aiAnalysis: { x: 1 }, closedAt: minutesAgo(600) } }, NOW)?.status).toBe(403);
    expect(tradeMediaRefusal({ isManual: true, isCommish: true, trade: { aiAnalysis: { x: 1 }, closedAt: minutesAgo(600) } }, NOW)).toBeNull();
  });
});
