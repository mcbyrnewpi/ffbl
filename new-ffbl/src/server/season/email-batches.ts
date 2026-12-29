// Send many emails as few requests (Resend's batch endpoint takes up to 100). One email per request
// ran into Resend's limit of 10 requests a second during the 5b staging run, and 6 of 16 roster
// emails were refused. A batch is all or nothing (strict validation), so it's counted that way.

export const BATCH_SIZE = 100;

type SendBatch<T> = (batch: T[]) => Promise<{ error: unknown }>;

export async function sendInBatches<T>(emails: T[], send: SendBatch<T>): Promise<{ sent: number; failed: number }> {
  let sent = 0;
  let failed = 0;
  for (let i = 0; i < emails.length; i += BATCH_SIZE) {
    const batch = emails.slice(i, i + BATCH_SIZE);
    try {
      const { error } = await send(batch);
      if (error) throw error;
      sent += batch.length;
    } catch (err) {
      failed += batch.length;
      console.error(`Non-fatal error: a batch of ${batch.length} emails wasn't sent:`, err);
    }
  }
  return { sent, failed };
}
