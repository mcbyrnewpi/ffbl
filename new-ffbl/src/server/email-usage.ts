// How close the league's email comes to Resend's free-plan cap (PLAN 6.2; owner, 2026-12-30: stay
// on the free plan, and say when Pro would be worth it). Resend counts every recipient as an
// email, caps the free plan at 100 a day, resets at midnight UTC, and refuses (never queues) mail
// over the cap. Pure: server/email.ts records each send and loads the rows.

export const RESEND_DAILY_CAP = 100;
const WINDOW_DAYS = 30;
const QUOTA_ERRORS = new Set(['daily_quota_exceeded', 'monthly_quota_exceeded']);

type SendRow = { createdAt: Date; recipients: number; failed: number; errorName: string | null };

export type EmailUsage = {
  cap: number;
  today: { sent: number; failed: number };
  last30: { sent: number; failed: number };
  /** The day the most mail was asked for (sent or refused), in the last 30 days. */
  busiest: { day: string; sent: number } | null;
  /** Days in the last 30 the cap refused mail. */
  capDays: string[];
  /** ok; watch: close to the cap, or refused once; upgrade: refused on two or more days. */
  advice: 'ok' | 'watch' | 'upgrade';
};

const utcDay = (d: Date) => d.toISOString().slice(0, 10);

export function summarizeEmailUsage(rows: SendRow[], now: Date): EmailUsage {
  const since = now.getTime() - WINDOW_DAYS * 24 * 60 * 60 * 1000;
  const recent = rows.filter((r) => r.createdAt.getTime() > since);
  const today = utcDay(now);
  const sum = (rs: SendRow[]) => ({ sent: rs.reduce((n, r) => n + r.recipients, 0), failed: rs.reduce((n, r) => n + r.failed, 0) });

  const asked = new Map<string, number>();
  for (const r of recent) asked.set(utcDay(r.createdAt), (asked.get(utcDay(r.createdAt)) ?? 0) + r.recipients + r.failed);
  const busiest = [...asked].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
  const capDays = [...new Set(recent.filter((r) => r.errorName && QUOTA_ERRORS.has(r.errorName)).map((r) => utcDay(r.createdAt)))].sort();

  const advice = capDays.length >= 2 ? 'upgrade' : capDays.length === 1 || (busiest?.[1] ?? 0) >= RESEND_DAILY_CAP - 20 ? 'watch' : 'ok';
  return {
    cap: RESEND_DAILY_CAP,
    today: sum(recent.filter((r) => utcDay(r.createdAt) === today)),
    last30: sum(recent),
    busiest: busiest ? { day: busiest[0], sent: busiest[1] } : null,
    capDays,
    advice,
  };
}

/** Who an email goes to: blanks and repeats dropped; everything to the override address on preview. */
export function recipientList(to: string[], override: string | undefined): string[] {
  const seen = new Set<string>();
  const list = to.map((e) => e.trim()).filter((e) => e && !seen.has(e.toLowerCase()) && seen.add(e.toLowerCase()));
  if (list.length === 0) return [];
  return override ? [override] : list;
}

const dayLabel = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

/** One line on whether the free plan is still enough, for the Commish Center. */
export function usageAdvice(usage: EmailUsage): string {
  const days = usage.capDays.map(dayLabel).join(', ');
  if (usage.advice === 'upgrade') return `The daily cap refused mail on ${usage.capDays.length} days in the last 30 (${days}). Resend Pro ($20 a month) removes the cap.`;
  if (usage.capDays.length === 1) return `The daily cap refused mail on ${days}. If it happens again, Resend Pro ($20 a month) removes the cap.`;
  if (usage.advice === 'watch' && usage.busiest) return `${dayLabel(usage.busiest.day)} came within ${usage.cap - usage.busiest.sent} of the daily cap. Worth watching on busy trade days.`;
  return 'Well under the daily cap. The free plan is enough.';
}
