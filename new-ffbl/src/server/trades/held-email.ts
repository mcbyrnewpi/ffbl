// Email each team newly asked to adjust its roster for a held trade. Sent after the
// transaction commits; a failed email never undoes the approval.
import { prisma } from '@/lib/prisma';
import { appUrl, sendEmails, teamEmails } from '@/server/email';
import { TradeHeldEmail } from '@/emails/TradeHeldEmail';
import type { ApproveResult } from './engine';
import { heldTradeNotice } from './held-notice';
import { loadLeagueState } from '@/server/season/load';

export async function emailHeldTrade(tradeId: string, result: ApproveResult) {
  const alerted = result.alerted ?? [];
  if (alerted.length === 0) return;
  try {
    const trade = await prisma.trade.findUniqueOrThrow({
      where: { id: tradeId },
      select: { approvals: { select: { teamId: true, team: { select: { name: true } } } } },
    });
    const { tradeDeadline } = await loadLeagueState();
    // Primary managers answer trades (decided 2026-12-18).
    const emails = await teamEmails(alerted.map((t) => t.teamId), { primaryOnly: true });

    await sendEmails(
      'TRADE_HELD',
      alerted.map((team) => {
        const notice = heldTradeNotice({
          partnerNames: trade.approvals.filter((a) => a.teamId !== team.teamId).map((a) => a.team.name),
          problem: team.problem,
          expiresAt: result.expiresAt ?? null,
          deadline: tradeDeadline,
        });
        return { to: emails.get(team.teamId) ?? [], subject: notice.subject, react: TradeHeldEmail({ ...notice, tradeId, appUrl: appUrl() }) };
      }),
    );
  } catch (err) {
    console.error('Non-fatal error: failed to send the trade-on-hold email:', err);
  }
}
