// The one way the app sends email (PLAN 6.2). Every send goes through `sendEmails`, which:
// - sends from EMAIL_FROM, with a default (E1: the login email had none);
// - applies TEST_EMAIL_OVERRIDE once, here (preview sends everything to one address); login
//   emails opt out, since they must reach whoever asked to sign in;
// - sends in batches, so a league-wide send is one request (email-batches.ts);
// - never throws (a failed email never undoes the action behind it), except for login;
// - records each send in EmailSend, so the Commish Center can show how close the league comes
//   to Resend's daily cap and whether the cap ever refused mail (email-usage.ts).
// League-wide emails keep everyone in To, so reply-all works for trade talk (owner, 2026-12-30);
// they go to managers, co-managers and the commissioner only, never to fans (6c).
import type { ReactElement } from 'react';
import { Resend } from 'resend';
import { prisma } from '@/lib/prisma';
import { errorName, sendInBatches } from './email-batches';
import { recipientList, summarizeEmailUsage, type EmailUsage } from './email-usage';

export type EmailKind = 'LOGIN' | 'INVITE' | 'TRADE_PROPOSED' | 'TRADE_HELD' | 'TRADE_ANNOUNCED' | 'ANNOUNCEMENT' | 'ROSTER_NOTICE';
export type Email = { to: string[]; subject: string; react: ReactElement };
/** Recipients Resend accepted, and recipients it refused or that weren't tried; and the same in emails. */
export type SendResult = { sent: number; failed: number; emailsSent: number; emailsFailed: number };
const NOTHING: SendResult = { sent: 0, failed: 0, emailsSent: 0, emailsFailed: 0 };

const DEFAULT_FROM = 'FFBL Commissioner <onboarding@resend.dev>';
export const emailFrom = () => process.env.EMAIL_FROM || DEFAULT_FROM;
export const appUrl = () => process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000';

let client: Resend | null = null;
const resend = () => (client ??= new Resend(process.env.RESEND_API_KEY));

async function record(kind: EmailKind, result: SendResult, error: string | null) {
  try {
    await prisma.emailSend.create({ data: { kind, recipients: result.sent, failed: result.failed, errorName: error } });
  } catch (err) {
    console.error('Non-fatal error: could not record an email send:', err);
  }
}

export async function sendEmails(kind: EmailKind, emails: Email[], opts: { useOverride?: boolean; throwOnFailure?: boolean } = {}): Promise<SendResult> {
  const override = opts.useOverride === false ? undefined : process.env.TEST_EMAIL_OVERRIDE || undefined;
  const messages = emails.map((e) => ({ from: emailFrom(), to: recipientList(e.to, override), subject: e.subject, react: e.react })).filter((m) => m.to.length > 0);
  if (messages.length === 0) return NOTHING;
  const allFailed = { sent: 0, failed: messages.reduce((n, m) => n + m.to.length, 0), emailsSent: 0, emailsFailed: messages.length };

  let result: SendResult;
  let error: string | null = null;
  if (!process.env.RESEND_API_KEY) {
    console.error(`Email not sent (${kind}): RESEND_API_KEY is not set.`);
    result = allFailed;
    error = 'missing_api_key';
  } else {
    try {
      const batch = await sendInBatches(messages, (b) => (b.length === 1 ? resend().emails.send(b[0]) : resend().batch.send(b)), (m) => m.to.length);
      result = { sent: batch.sent, failed: batch.failed, emailsSent: batch.emailsSent, emailsFailed: batch.emailsFailed };
      error = batch.errorNames[0] ?? null;
    } catch (err) {
      result = allFailed;
      error = errorName(err);
    }
  }
  await record(kind, result, error);
  if (opts.throwOnFailure && result.failed > 0) throw new Error(`Email not sent (${kind}): ${error}`);
  return result;
}

export const sendEmail = (kind: EmailKind, email: Email, opts?: { useOverride?: boolean; throwOnFailure?: boolean }) => sendEmails(kind, [email], opts);

const COMMISH_ROLES = ['COMMISH', 'ADMIN'] as const;

/** Everyone a league-wide email goes to: every team's managers and co-managers, and the commissioner. */
export async function leagueEmails(): Promise<string[]> {
  const users = await prisma.user.findMany({
    where: { email: { not: null }, OR: [{ teamId: { not: null } }, { role: { in: [...COMMISH_ROLES] } }] },
    select: { email: true },
    orderBy: { email: 'asc' },
  });
  return users.map((u) => u.email as string);
}

/** Each team's managers' addresses (or only its primary managers'). Teams with none are left out. */
export async function teamEmails(teamIds: string[], opts: { primaryOnly?: boolean } = {}): Promise<Map<string, string[]>> {
  const managers = await prisma.user.findMany({
    where: { teamId: { in: teamIds }, email: { not: null }, ...(opts.primaryOnly ? { isPrimaryManager: true } : {}) },
    select: { teamId: true, email: true },
  });
  const byTeam = new Map<string, string[]>();
  for (const m of managers) byTeam.set(m.teamId as string, [...(byTeam.get(m.teamId as string) ?? []), m.email as string]);
  return byTeam;
}

/** The last 30 days of sends, summarized for the Commish Center. */
export async function loadEmailUsage(now: Date = new Date()): Promise<EmailUsage> {
  const rows = await prisma.emailSend.findMany({
    where: { createdAt: { gt: new Date(now.getTime() - 31 * 24 * 60 * 60 * 1000) } },
    select: { createdAt: true, recipients: true, failed: true, errorName: true },
  });
  return summarizeEmailUsage(rows, now);
}
