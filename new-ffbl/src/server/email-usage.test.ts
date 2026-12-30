import { describe, expect, it } from 'vitest';
import { recipientList, summarizeEmailUsage, usageAdvice } from './email-usage';

const NOW = new Date('2026-12-30T15:00:00Z');
const row = (iso: string, recipients: number, failed = 0, errorName: string | null = null) => ({ createdAt: new Date(iso), recipients, failed, errorName });

describe('summarizeEmailUsage', () => {
  it("counts today's recipients by Resend's day, which starts at midnight UTC", () => {
    const usage = summarizeEmailUsage([row('2026-12-30T00:30:00Z', 16), row('2026-12-30T14:00:00Z', 3, 1), row('2026-12-29T23:59:00Z', 40)], NOW);
    expect(usage.today).toEqual({ sent: 19, failed: 1 });
    expect(usage.cap).toBe(100);
  });

  it('is fine on a quiet month', () => {
    const usage = summarizeEmailUsage([row('2026-12-20T12:00:00Z', 30)], NOW);
    expect(usage.advice).toBe('ok');
    expect(usage.busiest).toEqual({ day: '2026-12-20', sent: 30 });
  });

  it('says to watch when a day came within 20 of the cap, or the cap refused mail once', () => {
    expect(summarizeEmailUsage([row('2026-12-20T12:00:00Z', 70), row('2026-12-20T18:00:00Z', 12)], NOW).advice).toBe('watch');
    expect(summarizeEmailUsage([row('2026-12-21T12:00:00Z', 0, 16, 'daily_quota_exceeded')], NOW)).toMatchObject({ advice: 'watch', capDays: ['2026-12-21'] });
  });

  it('suggests Pro once the cap refused mail on two days in 30', () => {
    const usage = summarizeEmailUsage([row('2026-12-10T12:00:00Z', 0, 16, 'daily_quota_exceeded'), row('2026-12-21T12:00:00Z', 0, 3, 'daily_quota_exceeded')], NOW);
    expect(usage).toMatchObject({ advice: 'upgrade', capDays: ['2026-12-10', '2026-12-21'] });
  });

  it('ignores refusals that have nothing to do with the cap, and anything older than 30 days', () => {
    const usage = summarizeEmailUsage([row('2026-12-21T12:00:00Z', 0, 2, 'validation_error'), row('2026-11-01T12:00:00Z', 0, 50, 'daily_quota_exceeded')], NOW);
    expect(usage).toMatchObject({ advice: 'ok', capDays: [], last30: { sent: 0, failed: 2 } });
  });
});

describe('recipientList', () => {
  it('drops blanks and repeats, ignoring case', () => {
    expect(recipientList(['A@x.test', 'a@x.test ', '', 'b@x.test'], undefined)).toEqual(['A@x.test', 'b@x.test']);
  });

  it('sends everything to the override address on preview', () => {
    expect(recipientList(['a@x.test', 'b@x.test'], 'test@x.test')).toEqual(['test@x.test']);
  });

  it('sends nothing to nobody, even with an override', () => {
    expect(recipientList([], 'test@x.test')).toEqual([]);
  });
});

describe('usageAdvice', () => {
  const at = (rows: Parameters<typeof summarizeEmailUsage>[0]) => usageAdvice(summarizeEmailUsage(rows, NOW));

  it('says the free plan is enough on a quiet month', () => {
    expect(at([row('2026-12-20T12:00:00Z', 30)])).toBe('Well under the daily cap. The free plan is enough.');
  });

  it('names a close day', () => {
    expect(at([row('2026-12-20T12:00:00Z', 85)])).toBe('Dec 20 came within 15 of the daily cap. Worth watching on busy trade days.');
  });

  it('names the day the cap refused mail, and when Pro is worth it', () => {
    expect(at([row('2026-12-21T12:00:00Z', 0, 3, 'daily_quota_exceeded')])).toBe('The daily cap refused mail on Dec 21. If it happens again, Resend Pro ($20 a month) removes the cap.');
    expect(at([row('2026-12-10T12:00:00Z', 0, 3, 'daily_quota_exceeded'), row('2026-12-21T12:00:00Z', 0, 3, 'daily_quota_exceeded')])).toBe(
      'The daily cap refused mail on 2 days in the last 30 (Dec 10, Dec 21). Resend Pro ($20 a month) removes the cap.',
    );
  });
});
