// Commitments (decided 2026-12-18, extended 2026-12-21): a team commits its players and
// picks to a trade by proposing or approving it, and each can be committed to only one
// live trade at a time. Corresponding-move players count too. "Committed" is exactly the
// lock rule in locks.ts, read from the live trades, never from the `isTradeLocked` cache:
// the cache stays true after an offer passes its expiry.
import { TradeCancelReason, TradeStatus, type Prisma } from '@prisma/client';
import { pickTradeName } from '@/lib/picks';
import { badRequest, conflict } from '@/server/http';
import { liveLocks, loadLiveTrades, tradeLockIds } from './locks';
import type { TradeAssetInput } from './schemas';

type Tx = Prisma.TransactionClient;
type AssetIds = { playerIds: Iterable<string>; pickIds: Iterable<string> };
type AssetRef = Pick<TradeAssetInput, 'fromTeamId' | 'playerId' | 'draftPickId'>;

const playerLabel = (p: { firstName: string; lastName: string }) => `${p.firstName} ${p.lastName}`;


/**
 * Every asset must belong to the team giving it up, and picks must be unused. Without
 * this, a team could list a rival's player as its own and so lock him, and cancel other
 * teams' offers for him.
 */
export async function assertOwned(tx: Tx, assets: AssetRef[]): Promise<void> {
  const playerIds = assets.flatMap((a) => (a.playerId ? [a.playerId] : []));
  const pickIds = assets.flatMap((a) => (a.draftPickId ? [a.draftPickId] : []));
  if (new Set(playerIds).size !== playerIds.length || new Set(pickIds).size !== pickIds.length) {
    throw badRequest('The same player or pick is in this trade twice.');
  }

  const players = await tx.player.findMany({
    where: { id: { in: playerIds } },
    select: { id: true, firstName: true, lastName: true, teamId: true },
  });
  const picks = await tx.draftPick.findMany({
    where: { id: { in: pickIds } },
    select: { id: true, year: true, round: true, currentOwnerId: true, playerId: true, forfeitedAt: true, originalOwner: { select: { name: true } } },
  });
  const playerById = new Map(players.map((p) => [p.id, p]));
  const pickById = new Map(picks.map((k) => [k.id, k]));

  for (const asset of assets) {
    if (asset.playerId) {
      const player = playerById.get(asset.playerId);
      if (!player) throw badRequest('A player in this trade does not exist.');
      if (player.teamId !== asset.fromTeamId) throw conflict(`${playerLabel(player)} is not on the team trading him away.`);
    }
    if (asset.draftPickId) {
      const pick = pickById.get(asset.draftPickId);
      if (!pick) throw badRequest('A draft pick in this trade does not exist.');
      if (pick.currentOwnerId !== asset.fromTeamId) throw conflict(`${pickTradeName(pick, pick.originalOwner.name)} is not owned by the team trading it away.`);
      if (pick.playerId) throw conflict(`${pickTradeName(pick, pick.originalOwner.name)} has already been used.`);
      if (pick.forfeitedAt) throw conflict(`${pickTradeName(pick, pick.originalOwner.name)} was forfeited.`);
    }
  }
}

/** Refuse if any of these players or picks is committed to a live trade other than `exceptTradeId`. */
export async function assertNotCommitted(
  tx: Tx,
  input: AssetIds & { actingTeamId: string; exceptTradeId?: string; now: Date },
): Promise<void> {
  const committed = await liveLocks(tx, input.now, input.exceptTradeId);

  const playerId = [...input.playerIds].find((id) => committed.players.has(id));
  const pickId = [...input.pickIds].find((id) => committed.picks.has(id));
  if (!playerId && !pickId) return;

  let label: string;
  let ownerId: string | null;
  if (playerId) {
    const player = await tx.player.findUniqueOrThrow({ where: { id: playerId }, select: { firstName: true, lastName: true, teamId: true } });
    label = playerLabel(player);
    ownerId = player.teamId;
  } else {
    const pick = await tx.draftPick.findUniqueOrThrow({
      where: { id: pickId },
      select: { year: true, round: true, pickNumber: true, currentOwnerId: true, originalOwner: { select: { name: true } } },
    });
    label = pickTradeName(pick, pick.originalOwner.name);
    ownerId = pick.currentOwnerId;
  }

  // Another team learns only that the asset is in *a* proposed trade, not which one.
  throw conflict(
    ownerId === input.actingTeamId
      ? `${label} is already in one of your proposed trades. Withdraw or decline it first.`
      : `${label} is in a proposed trade, so can't be part of another offer right now.`,
  );
}

/**
 * `teamId` has just committed these assets to `exceptTradeId`: cancel every other live
 * trade that asks for one of them. Returns what those trades involved, so the caller can
 * recompute the locks they held.
 */
export async function cancelConflictingTrades(
  tx: Tx,
  input: AssetIds & { teamId: string; exceptTradeId: string; now: Date; reason?: TradeCancelReason },
): Promise<{ playerIds: Set<string>; pickIds: Set<string> }> {
  const committedPlayers = new Set(input.playerIds);
  const committedPicks = new Set(input.pickIds);
  const conflicting = (await loadLiveTrades(tx, input.now)).filter(
    (t) =>
      t.id !== input.exceptTradeId &&
      t.assets.some(
        (a) => (a.playerId && committedPlayers.has(a.playerId)) || (a.draftPickId && committedPicks.has(a.draftPickId)),
      ),
  );

  const released = { playerIds: new Set<string>(), pickIds: new Set<string>() };
  if (conflicting.length === 0) return released;

  await tx.trade.updateMany({
    where: { id: { in: conflicting.map((t) => t.id) }, status: TradeStatus.PENDING },
    data: {
      status: TradeStatus.CANCELLED,
      cancelReason: input.reason ?? TradeCancelReason.ASSET_UNAVAILABLE,
      cancelledByTeamId: input.teamId,
      closedAt: input.now,
    },
  });
  for (const trade of conflicting) {
    const ids = tradeLockIds(trade);
    ids.playerIds.forEach((id) => released.playerIds.add(id));
    ids.pickIds.forEach((id) => released.pickIds.add(id));
  }
  return released;
}
