// Email every manager (primary and co-managers) of each team whose roster needs fixing: over the
// offseason cap, or over a limit. The commissioner chooses to send these from the League status
// panel. A failed email is logged and skipped, never thrown.
import { Resend } from 'resend';
import { prisma } from '@/lib/prisma';
import { RosterNoticeEmail } from '@/emails/RosterNoticeEmail';
import { loadOverLimitTeams } from './limits';
import { overCapNotice, overLimitNotice, type Notice } from './notices';
import { loadComplianceReport } from './phase';

/** Each team's managers' email addresses. Teams with none are left out. */
export async function managerEmails(teamIds: string[]): Promise<Map<string, string[]>> {
  const managers = await prisma.user.findMany({ where: { teamId: { in: teamIds }, email: { not: null } }, select: { teamId: true, email: true } });
  const byTeam = new Map<string, string[]>();
  for (const m of managers) byTeam.set(m.teamId as string, [...(byTeam.get(m.teamId as string) ?? []), m.email as string]);
  return byTeam;
}

/** How many managers an email to each team would reach, for the panel's confirm step. */
export async function managerCounts(teamIds: string[]): Promise<Record<string, number>> {
  const emails = await managerEmails(teamIds);
  return Object.fromEntries(teamIds.map((id) => [id, emails.get(id)?.length ?? 0]));
}

type TeamNotice = Notice & { teamId: string; teamName: string };

/** Returns how many teams were emailed. */
async function sendTeamNotices(notices: TeamNotice[]): Promise<number> {
  if (notices.length === 0) return 0;
  const resend = new Resend(process.env.RESEND_API_KEY);
  const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000';
  const emails = await managerEmails(notices.map((n) => n.teamId));
  let sent = 0;
  for (const notice of notices) {
    // Preview sends everything to one address.
    const to = process.env.TEST_EMAIL_OVERRIDE ? [process.env.TEST_EMAIL_OVERRIDE] : (emails.get(notice.teamId) ?? []);
    if (to.length === 0) continue;
    try {
      const { error } = await resend.emails.send({
        from: process.env.EMAIL_FROM || 'FFBL Commissioner <onboarding@resend.dev>',
        to,
        subject: notice.subject,
        react: RosterNoticeEmail({ ...notice, appUrl }),
      });
      if (error) throw error;
      sent += 1;
    } catch (err) {
      console.error(`Non-fatal error: failed to send "${notice.subject}" to ${notice.teamName}:`, err);
    }
  }
  return sent;
}

export async function emailOverCapTeams(afterCompliance: boolean): Promise<number> {
  const { cap, rows } = await loadComplianceReport();
  return sendTeamNotices(rows.filter((r) => r.over > 0).map((r) => ({ ...r, ...overCapNotice({ ...r, cap, afterCompliance }) })));
}

export async function emailOverLimitTeams(): Promise<number> {
  return sendTeamNotices((await loadOverLimitTeams()).map((t) => ({ ...t, ...overLimitNotice(t) })));
}
