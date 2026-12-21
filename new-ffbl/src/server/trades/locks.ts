// Trade locks (decided 2026-12-18). `isTradeLocked` on players and picks is a cache of
// one rule, and recomputeLocks is the only code that writes it:
//
//   An asset is locked while it's in a live trade (PENDING and not past expiresAt) and
//   the team giving it up has approved. A corresponding-move player is locked once his
//   team's approval carrying that move is recorded.
//
// Teams that haven't approved keep their assets free, so execution must re-check
// ownership (PLAN T6). commitments.ts keeps an asset from being held by two trades. Recomputing instead of setting and clearing by hand is what
// removes T1–T4: nothing can be left locked, or unlocked while another trade holds it.
import type { Prisma } from '@prisma/client';
import { movePlayerIds, readStoredMoves } from './schemas';

export type LockTrade = {
  status: string;
  expiresAt: Date | null;
  assets: { fromTeamId: string; playerId: string | null; draftPickId: string | null }[];
  approvals: { teamId: string; status: string; correspondingMoves: unknown }[];
};

export const isLive = (t: { status: string; expiresAt: Date | null }, now: Date) =>
  t.status === 'PENDING' && (t.expiresAt === null || t.expiresAt > now);

/** Pure: which players and picks the given trades lock. */
export function computeLocks(trades: LockTrade[], now: Date): { players: Set<string>; picks: Set<string> } {
  const players = new Set<string>();
  const picks = new Set<string>();

  for (const trade of trades) {
    if (!isLive(trade, now)) continue;
    const approved = new Set(trade.approvals.filter((a) => a.status === 'APPROVED').map((a) => a.teamId));

    for (const asset of trade.assets) {
      if (!approved.has(asset.fromTeamId)) continue;
      if (asset.playerId) players.add(asset.playerId);
      if (asset.draftPickId) picks.add(asset.draftPickId);
    }
    for (const approval of trade.approvals) {
      if (approval.status !== 'APPROVED') continue;
      for (const playerId of movePlayerIds(readStoredMoves(approval.correspondingMoves))) players.add(playerId);
    }
  }
  return { players, picks };
}

const lockTradeSelect = {
  id: true,
  status: true,
  expiresAt: true,
  initiatingTeamId: true,
  assets: { select: { fromTeamId: true, toTeamId: true, playerId: true, draftPickId: true } },
  approvals: { select: { teamId: true, status: true, correspondingMoves: true } },
} satisfies Prisma.TradeSelect;

/** Every live trade, with what the lock rule needs. A handful in a 16-team league. */
export const loadLiveTrades = (tx: Prisma.TransactionClient, now: Date) =>
  tx.trade.findMany({
    where: { status: 'PENDING', OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
    select: lockTradeSelect,
  });

/**
 * What is locked right now, from the live trades rather than the `isTradeLocked` cache.
 * `exceptTradeId` leaves one trade out: the one being approved, or the one a counter replaces.
 */
export async function liveLocks(tx: Prisma.TransactionClient, now: Date, exceptTradeId?: string) {
  const trades = await loadLiveTrades(tx, now);
  return computeLocks(trades.filter((t) => t.id !== exceptTradeId), now);
}

/**
 * Refresh `isTradeLocked` for the given players and picks from every live trade.
 * Call it at the end of each trade action with every asset and move player it touched.
 */
export async function recomputeLocks(
  tx: Prisma.TransactionClient,
  ids: { playerIds: Iterable<string>; pickIds: Iterable<string> },
  now: Date = new Date(),
): Promise<void> {
  const playerIds = [...new Set(ids.playerIds)];
  const pickIds = [...new Set(ids.pickIds)];
  if (playerIds.length === 0 && pickIds.length === 0) return;

  // A player can be held by a trade as an asset or as a corresponding move. Moves live
  // in JSON, so load every live trade's approvals.
  const locked = await liveLocks(tx, now);

  const lockedPlayers = playerIds.filter((id) => locked.players.has(id));
  const freePlayers = playerIds.filter((id) => !locked.players.has(id));
  const lockedPicks = pickIds.filter((id) => locked.picks.has(id));
  const freePicks = pickIds.filter((id) => !locked.picks.has(id));

  if (lockedPlayers.length) await tx.player.updateMany({ where: { id: { in: lockedPlayers } }, data: { isTradeLocked: true } });
  if (freePlayers.length) await tx.player.updateMany({ where: { id: { in: freePlayers } }, data: { isTradeLocked: false } });
  if (lockedPicks.length) await tx.draftPick.updateMany({ where: { id: { in: lockedPicks } }, data: { isTradeLocked: true } });
  if (freePicks.length) await tx.draftPick.updateMany({ where: { id: { in: freePicks } }, data: { isTradeLocked: false } });
}

/** Every player and pick a trade involves: its assets plus all stored moves. */
export function tradeLockIds(trade: Pick<LockTrade, 'assets' | 'approvals'>, extraMoves: unknown[] = []) {
  const playerIds = new Set<string>();
  const pickIds = new Set<string>();
  for (const a of trade.assets) {
    if (a.playerId) playerIds.add(a.playerId);
    if (a.draftPickId) pickIds.add(a.draftPickId);
  }
  for (const moves of [...trade.approvals.map((a) => a.correspondingMoves), ...extraMoves]) {
    for (const playerId of movePlayerIds(readStoredMoves(moves))) playerIds.add(playerId);
  }
  return { playerIds, pickIds };
}
