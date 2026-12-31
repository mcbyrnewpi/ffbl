import { describe, expect, it } from 'vitest';
import { analysisView, readAnalysis, STALE_MS } from './analysis';

const now = new Date('2027-01-01T12:00:00Z');
const ago = (ms: number) => new Date(now.getTime() - ms).toISOString();
const four = { rnd: 'a', frontOffice: 'b', familyGuy: 'c', seinfeld: 'd' };

describe('readAnalysis', () => {
  it('reads the step 7 shape', () => {
    expect(readAnalysis({ status: 'READY', takes: four, startedAt: ago(0) })?.takes.seinfeld).toBe('d');
  });

  it('treats nothing, and the old persona-keyed shape, as no write-up', () => {
    expect(readAnalysis(null)).toBeNull();
    expect(readAnalysis({ theStathead: 'x', theSeinfeld: 'y' })).toBeNull();
  });
});

describe('analysisView', () => {
  it('shows "being written" just after the trade closes, then offers a retry once it looks dropped', () => {
    expect(analysisView(null, new Date(ago(1000)), now)).toEqual({ state: 'writing' });
    expect(analysisView(null, new Date(ago(STALE_MS + 1)), now)).toEqual({ state: 'missing', overCap: false });
    expect(analysisView({ status: 'PENDING', takes: {}, startedAt: ago(1000) }, null, now)).toEqual({ state: 'writing' });
    expect(analysisView({ status: 'PENDING', takes: {}, startedAt: ago(STALE_MS + 1) }, null, now)).toEqual({ state: 'missing', overCap: false });
  });

  it('shows the takes it has, and says when some are missing', () => {
    // A step 7 write-up has takes but no verdict, so Retry still has the verdict to write.
    expect(analysisView({ status: 'READY', takes: four, startedAt: ago(0) }, null, now)).toEqual({ state: 'ready', verdict: null, takes: four, incomplete: true, overCap: false });
    expect(analysisView({ status: 'FAILED', reason: 'ERROR', takes: { seinfeld: 'd' }, startedAt: ago(0) }, null, now)).toEqual({
      state: 'ready',
      verdict: null,
      takes: { seinfeld: 'd' },
      incomplete: true,
      overCap: false,
    });
  });

  it('says when the cap skipped the automatic run', () => {
    expect(analysisView({ status: 'FAILED', reason: 'OVER_CAP', takes: {}, startedAt: ago(0) }, null, now)).toEqual({ state: 'missing', overCap: true });
  });
});
