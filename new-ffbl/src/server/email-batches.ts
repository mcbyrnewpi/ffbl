// Send many emails as few requests (Resend's batch endpoint takes up to 100). One email per request
// ran into Resend's limit of 10 requests a second during the 5b staging run, and 6 of 16 roster
// emails were refused. A batch is all or nothing (strict validation), so it's counted that way.
// Counts are weighted by `weight` (server/email.ts passes each email's recipient count, which is
// what Resend's quota counts), and each refusal's error name is kept, e.g. daily_quota_exceeded.

export const BATCH_SIZE = 100;

type SendBatch<T> = (batch: T[]) => Promise<{ error: unknown }>;

/** `sent`/`failed` are weighted (recipients); `emailsSent`/`emailsFailed` count emails. */
export type BatchResult = { sent: number; failed: number; emailsSent: number; emailsFailed: number; errorNames: string[] };

/** Resend's error name ("daily_quota_exceeded"), or the thrown error's. */
export const errorName = (err: unknown): string => (err && typeof err === 'object' && 'name' in err && typeof err.name === 'string' ? err.name : 'unknown_error');

export async function sendInBatches<T>(emails: T[], send: SendBatch<T>, weight: (email: T) => number = () => 1): Promise<BatchResult> {
  let sent = 0;
  let failed = 0;
  let emailsSent = 0;
  let emailsFailed = 0;
  const errorNames: string[] = [];
  for (let i = 0; i < emails.length; i += BATCH_SIZE) {
    const batch = emails.slice(i, i + BATCH_SIZE);
    const count = batch.reduce((n, e) => n + weight(e), 0);
    try {
      const { error } = await send(batch);
      if (error) throw error;
      sent += count;
      emailsSent += batch.length;
    } catch (err) {
      failed += count;
      emailsFailed += batch.length;
      errorNames.push(errorName(err));
      console.error(`Non-fatal error: a batch of ${batch.length} emails wasn't sent:`, err);
    }
  }
  return { sent, failed, emailsSent, emailsFailed, errorNames };
}
