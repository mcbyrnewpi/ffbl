// Trade locks as a roster page shows them: whether each player is held by a live trade,
// and a link to that trade for viewers allowed to open it.
import { prisma } from '@/lib/prisma';
import { canViewTrade, type Viewer } from '@/server/auth';
import { computeLocks, loadLiveTrades } from './locks';
import { movePlayerIds, readStoredMoves } from './schemas';

export async function withTradeLocks<P extends { id: string }>(
  players: P[],
  viewer: Viewer | null,
  now: Date = new Date(),
): Promise<(P & { isTradeLocked: boolean; pendingTradeId: string | null })[]> {
  const trades = await loadLiveTrades(prisma, now);
  const locked = computeLocks(trades, now).players;

  const linkFor = new Map<string, string>();
  for (const trade of trades) {
    if (!canViewTrade(viewer, trade)) continue;
    const held = computeLocks([trade], now).players;
    const linkable = [
      ...trade.assets.flatMap((a) => (a.playerId ? [a.playerId] : [])),
      // Corresponding moves are private to the team planning them, even within the trade.
      ...trade.approvals
        .filter((a) => a.teamId === viewer?.teamId)
        .flatMap((a) => movePlayerIds(readStoredMoves(a.correspondingMoves))),
    ];
    for (const id of linkable) if (held.has(id)) linkFor.set(id, trade.id);
  }

  return players.map((p) => ({ ...p, isTradeLocked: locked.has(p.id), pendingTradeId: linkFor.get(p.id) ?? null }));
}
