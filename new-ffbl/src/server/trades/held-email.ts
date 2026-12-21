// Email each team newly asked to adjust its roster for a held trade. Sent after the
// transaction commits; a failed email never undoes the approval.
import { Resend } from 'resend';
import { prisma } from '@/lib/prisma';
import { TradeHeldEmail } from '@/emails/TradeHeldEmail';
import type { ApproveResult } from './engine';
import { heldTradeNotice } from './held-notice';

const resend = new Resend(process.env.RESEND_API_KEY);

export async function emailHeldTrade(tradeId: string, result: ApproveResult) {
  const alerted = result.alerted ?? [];
  if (alerted.length === 0) return;
  try {
    const trade = await prisma.trade.findUniqueOrThrow({
      where: { id: tradeId },
      select: { approvals: { select: { teamId: true, team: { select: { name: true } } } } },
    });
    const settings = await prisma.leagueSettings.findUnique({ where: { id: 1 }, select: { tradeDeadline: true } });
    const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000';

    for (const team of alerted) {
      // Primary managers answer trades (decided 2026-12-18). Preview sends everything to one address.
      const to = process.env.TEST_EMAIL_OVERRIDE
        ? [process.env.TEST_EMAIL_OVERRIDE]
        : (
            await prisma.user.findMany({
              where: { teamId: team.teamId, isPrimaryManager: true, email: { not: null } },
              select: { email: true },
            })
          ).map((u) => u.email as string);
      if (to.length === 0) continue;

      const notice = heldTradeNotice({
        partnerNames: trade.approvals.filter((a) => a.teamId !== team.teamId).map((a) => a.team.name),
        problem: team.problem,
        expiresAt: result.expiresAt ?? null,
        deadline: settings?.tradeDeadline ?? null,
      });
      await resend.emails.send({
        from: process.env.EMAIL_FROM || 'FFBL Commissioner <onboarding@resend.dev>',
        to,
        subject: notice.subject,
        react: TradeHeldEmail({ ...notice, tradeId, appUrl }),
      });
    }
  } catch (err) {
    console.error('Non-fatal error: failed to send the trade-on-hold email:', err);
  }
}
