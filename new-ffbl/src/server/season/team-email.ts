// Email every manager (primary and co-managers) of each team whose roster needs fixing: over the
// offseason cap, or over a limit. The commissioner chooses to send these from the League status
// panel. They go in batches (email-batches.ts); a failed batch is logged and counted, never thrown.
import { Resend } from 'resend';
import { prisma } from '@/lib/prisma';
import { RosterNoticeEmail } from '@/emails/RosterNoticeEmail';
import { sendInBatches } from './email-batches';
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

/** How many teams were emailed, and how many weren't because the email service refused them. */
export type EmailResult = { emailed: number; emailFailed: number };
export const NO_EMAIL: EmailResult = { emailed: 0, emailFailed: 0 };

async function sendTeamNotices(notices: TeamNotice[]): Promise<EmailResult> {
  if (notices.length === 0) return NO_EMAIL;
  const resend = new Resend(process.env.RESEND_API_KEY);
  const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000';
  const from = process.env.EMAIL_FROM || 'FFBL Commissioner <onboarding@resend.dev>';
  const emails = await managerEmails(notices.map((n) => n.teamId));
  // One email per team, to all its managers. Preview sends everything to one address.
  const messages = notices.flatMap((notice) => {
    const to = process.env.TEST_EMAIL_OVERRIDE ? [process.env.TEST_EMAIL_OVERRIDE] : (emails.get(notice.teamId) ?? []);
    return to.length ? [{ from, to, subject: notice.subject, react: RosterNoticeEmail({ ...notice, appUrl }) }] : [];
  });
  const { sent, failed } = await sendInBatches(messages, (batch) => resend.batch.send(batch));
  return { emailed: sent, emailFailed: failed };
}

export async function emailOverCapTeams(afterCompliance: boolean): Promise<EmailResult> {
  const { cap, rows } = await loadComplianceReport();
  return sendTeamNotices(rows.filter((r) => r.over > 0).map((r) => ({ ...r, ...overCapNotice({ ...r, cap, afterCompliance }) })));
}

export async function emailOverLimitTeams(): Promise<EmailResult> {
  return sendTeamNotices((await loadOverLimitTeams()).map((t) => ({ ...t, ...overLimitNotice(t) })));
}
