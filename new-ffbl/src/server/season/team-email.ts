// Email every manager (primary and co-managers) of each team whose roster needs fixing: over the
// offseason cap, or over a limit. The commissioner chooses to send these from the League status
// panel. They go out through server/email.ts in one batch; a refusal is counted, never thrown.
import { RosterNoticeEmail } from '@/emails/RosterNoticeEmail';
import { appUrl, sendEmails, teamEmails } from '@/server/email';
import { loadOverLimitTeams } from './limits';
import { overCapNotice, overLimitNotice, type Notice } from './notices';
import { loadComplianceReport } from './phase';

/** How many managers an email to each team would reach, for the panel's confirm step. */
export async function managerCounts(teamIds: string[]): Promise<Record<string, number>> {
  const emails = await teamEmails(teamIds);
  return Object.fromEntries(teamIds.map((id) => [id, emails.get(id)?.length ?? 0]));
}

type TeamNotice = Notice & { teamId: string; teamName: string };

/** How many teams were emailed, and how many weren't because the email service refused them. */
export type EmailResult = { emailed: number; emailFailed: number };
export const NO_EMAIL: EmailResult = { emailed: 0, emailFailed: 0 };

async function sendTeamNotices(notices: TeamNotice[]): Promise<EmailResult> {
  if (notices.length === 0) return NO_EMAIL;
  const emails = await teamEmails(notices.map((n) => n.teamId));
  // One email per team, to all its managers.
  const result = await sendEmails(
    'ROSTER_NOTICE',
    notices.map((notice) => ({ to: emails.get(notice.teamId) ?? [], subject: notice.subject, react: RosterNoticeEmail({ ...notice, appUrl: appUrl() }) })),
  );
  return { emailed: result.emailsSent, emailFailed: result.emailsFailed };
}

export async function emailOverCapTeams(afterCompliance: boolean): Promise<EmailResult> {
  const { cap, rows } = await loadComplianceReport();
  return sendTeamNotices(rows.filter((r) => r.over > 0).map((r) => ({ ...r, ...overCapNotice({ ...r, cap, afterCompliance }) })));
}

export async function emailOverLimitTeams(): Promise<EmailResult> {
  return sendTeamNotices((await loadOverLimitTeams()).map((t) => ({ ...t, ...overLimitNotice(t) })));
}
