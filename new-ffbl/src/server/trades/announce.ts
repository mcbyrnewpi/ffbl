// What happens when a trade completes (PLAN step 7): the league email goes out before the
// response, so it never depends on the AI; the AI takes are written after the response.
// The email copy is unchanged; all email copy is reworked together later (owner, 2026-12-30).
import { after } from 'next/server';
import { prisma } from '@/lib/prisma';
import { appUrl, leagueEmails, sendEmail } from '@/server/email';
import { writeTradeAnalysis } from '@/server/ai/write';

/** The league's trade email: who receives what, grouped by team. A failed send never undoes the trade. */
export async function announceTrade(tradeId: string): Promise<void> {
  try {
    const trade = await prisma.trade.findUniqueOrThrow({
      where: { id: tradeId },
      select: {
        assets: {
          select: {
            fromTeamId: true,
            toTeamId: true,
            pickNameSnapshot: true,
            player: { select: { firstName: true, lastName: true } },
            draftPick: { select: { year: true, round: true, originalOwnerId: true } },
          },
        },
      },
    });
    const teamIds = [...new Set(trade.assets.flatMap((a) => [a.fromTeamId, a.toTeamId]))];
    const teams = await prisma.team.findMany({ where: { id: { in: teamIds } }, select: { id: true, name: true } });
    const teamName = new Map(teams.map((t) => [t.id, t.name]));

    const grouped = new Map<string, string[]>();
    for (const asset of trade.assets) {
      const to = teamName.get(asset.toTeamId) ?? 'Unknown';
      const name = asset.player
        ? `${asset.player.firstName} ${asset.player.lastName}`
        : // The proposal-time label names the pick's original team, which is often not in the
          // trade (so not in teamName). Fall back only for trades without a snapshot.
          (asset.pickNameSnapshot ?? `${asset.draftPick?.year} Round ${asset.draftPick?.round} Pick (${teamName.get(asset.draftPick?.originalOwnerId ?? '') ?? 'Unknown'})`);
      grouped.set(to, [...(grouped.get(to) ?? []), name]);
    }
    const tradeDetails = [...grouped.keys()].sort().map((teamName) => ({ teamName, assets: grouped.get(teamName)! }));

    const dateString = new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    const subject = `${dateString} FFBL Trade: ${[...teamName.values()].join(' & ')}`;

    // Everyone in the league, in To, so reply-all works for trade talk (server/email.ts).
    const { TradeAnnouncementEmail } = await import('@/emails/TradeAnnouncementEmail');
    await sendEmail('TRADE_ANNOUNCED', { to: await leagueEmails(), subject, react: TradeAnnouncementEmail({ subject, tradeDetails, tradeId, appUrl: appUrl() }) });
  } catch (err) {
    console.error('Non-fatal error: failed to send the trade announcement email:', err);
  }
}

/** Call from a route handler once a trade has executed: email now, AI analysis after the response. */
export async function tradeExecuted(tradeId: string): Promise<void> {
  await announceTrade(tradeId);
  // Best-effort (Next's after() isn't retried); a dropped run shows the commissioner a Retry.
  after(() =>
    writeTradeAnalysis(tradeId, { manual: false }).then(
      () => undefined,
      (err) => console.error('AI analysis failed:', err),
    ),
  );
}
