// Email every manager of each team over the offseason roster cap. The commissioner chooses to
// send it from the League status panel. A failed email is logged and skipped, never thrown.
import { Resend } from 'resend';
import { OverCapEmail } from '@/emails/OverCapEmail';
import { overCapNotice } from './compliance';
import { overCapRecipients } from './phase';

const resend = new Resend(process.env.RESEND_API_KEY);

/** Returns how many teams were emailed. */
export async function emailOverCapTeams(afterCompliance: boolean): Promise<number> {
  const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000';
  let sent = 0;
  for (const team of await overCapRecipients()) {
    // Preview sends everything to one address.
    const to = process.env.TEST_EMAIL_OVERRIDE ? [process.env.TEST_EMAIL_OVERRIDE] : team.emails;
    if (to.length === 0) continue;
    const notice = overCapNotice({ ...team, afterCompliance });
    try {
      const { error } = await resend.emails.send({
        from: process.env.EMAIL_FROM || 'FFBL Commissioner <onboarding@resend.dev>',
        to,
        subject: notice.subject,
        react: OverCapEmail({ ...notice, teamId: team.teamId, appUrl }),
      });
      if (error) throw error;
      sent += 1;
    } catch (err) {
      console.error(`Non-fatal error: failed to send the over-cap email to ${team.teamName}:`, err);
    }
  }
  return sent;
}
