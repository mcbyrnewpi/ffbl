// The note a proposer sends with an offer. It's kept as the trade's first comment (the
// TradeComment table, which nothing else writes yet). It's negotiation talk, so only the
// teams in the trade and the commissioner see it, even after the trade goes through and the
// rest of the trade page becomes public.
import type { Prisma } from '@prisma/client';

export { NoteSchema } from './schemas';

/** `viewer.isCommish` from auth's `isCommish`, passed in so this stays pure. */
export function canSeeTradeNote(
  viewer: { teamId: string | null; isCommish: boolean } | null,
  trade: { initiatingTeamId: string; assets: { fromTeamId: string; toTeamId: string }[] },
): boolean {
  if (!viewer) return false;
  if (viewer.isCommish) return true;
  if (!viewer.teamId) return false;
  return trade.initiatingTeamId === viewer.teamId || trade.assets.some((a) => a.fromTeamId === viewer.teamId || a.toTeamId === viewer.teamId);
}

/** The proposer's note on a trade, if there is one. */
export async function loadTradeNote(db: Prisma.TransactionClient, trade: { id: string; proposedByUserId: string | null }) {
  if (!trade.proposedByUserId) return null;
  const comment = await db.tradeComment.findFirst({
    where: { tradeId: trade.id, userId: trade.proposedByUserId },
    orderBy: { createdAt: 'asc' },
    select: { content: true },
  });
  return comment?.content ?? null;
}
