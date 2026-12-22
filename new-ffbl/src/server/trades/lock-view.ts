// Trade locks as a roster or picks page shows them: whether each player or pick is held by
// a live trade, and a link to that trade for viewers allowed to open it.
import { prisma } from '@/lib/prisma';
import { canViewTrade, type Viewer } from '@/server/auth';
import { computeLocks, loadLiveTrades } from './locks';
import { movePlayerIds, readStoredMoves } from './schemas';

type Locked = { isTradeLocked: boolean; pendingTradeId: string | null };

async function lockView(viewer: Viewer | null, now: Date) {
  const trades = await loadLiveTrades(prisma, now);
  const locked = computeLocks(trades, now);

  const playerLink = new Map<string, string>();
  const pickLink = new Map<string, string>();
  for (const trade of trades) {
    if (!canViewTrade(viewer, trade)) continue;
    const held = computeLocks([trade], now);
    const players = [
      ...trade.assets.flatMap((a) => (a.playerId ? [a.playerId] : [])),
      // Corresponding moves are private to the team planning them, even within the trade.
      ...trade.approvals
        .filter((a) => a.teamId === viewer?.teamId)
        .flatMap((a) => movePlayerIds(readStoredMoves(a.correspondingMoves))),
    ];
    for (const id of players) if (held.players.has(id)) playerLink.set(id, trade.id);
    for (const a of trade.assets) if (a.draftPickId && held.picks.has(a.draftPickId)) pickLink.set(a.draftPickId, trade.id);
  }
  return { locked, playerLink, pickLink };
}

export async function withTradeLocks<P extends { id: string }>(
  players: P[],
  viewer: Viewer | null,
  now: Date = new Date(),
): Promise<(P & Locked)[]> {
  const { locked, playerLink } = await lockView(viewer, now);
  return players.map((p) => ({ ...p, isTradeLocked: locked.players.has(p.id), pendingTradeId: playerLink.get(p.id) ?? null }));
}

export async function withPickTradeLocks<K extends { id: string }>(
  picks: K[],
  viewer: Viewer | null,
  now: Date = new Date(),
): Promise<(K & Locked)[]> {
  const { locked, pickLink } = await lockView(viewer, now);
  return picks.map((k) => ({ ...k, isTradeLocked: locked.picks.has(k.id), pendingTradeId: pickLink.get(k.id) ?? null }));
}
