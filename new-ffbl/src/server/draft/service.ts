// The draft: making and undoing picks (PLAN D1). Every check runs inside the trade lock
// (server/trades/transaction.ts), so a pick and a trade involving it are handled in turn:
// a pick traded while its window is open belongs to the new team by the time it's used.
//
// Rules (owner, 2026-12-23):
//   - a team's managers (co-managers too) use their own pick, only when it's on the clock
//     (clock.ts) and the draft is open;
//   - the commissioner can make any pick, for any team, in any order, open or paused;
//   - the commissioner can dock (forfeit) an unused pick, with a reason, and restore it.
//     It stays on the board; the clock skips it, and it can't be traded or used;
//   - the player must be a free agent and not retired. He joins with no level, to be
//     placed after the draft ("Drafted, not placed", R6);
//   - using a pick cancels pending offers that include it. A trade every team has
//     approved is not backed out of, so its pick waits, unless the commissioner makes it.
import type { Viewer } from '@/server/auth';
import { badRequest, conflict, forbidden, notFound } from '@/server/http';
import { isCommish } from '@/server/roles';
import { pickTradeName } from '@/lib/picks';
import { cancelConflictingTrades } from '@/server/trades/commitments';
import { loadLiveTrades, recomputeLocks } from '@/server/trades/locks';
import { tradeTransaction } from '@/server/trades/transaction';
import { logTransaction } from '@/server/transactions/log';
import { clockState } from './clock';

export type PickInput = { draftPickId: string; playerId: string };

export function makePick(viewer: Viewer, input: PickInput, now: Date = new Date()) {
  const commish = isCommish(viewer);
  return tradeTransaction(now, async (tx) => {
    const pick = await tx.draftPick.findUnique({
      where: { id: input.draftPickId },
      include: { currentOwner: { select: { name: true } }, originalOwner: { select: { name: true } } },
    });
    if (!pick) throw notFound('That pick does not exist.');
    if (pick.playerId) throw conflict('This pick has already been made.');
    if (pick.forfeitedAt) throw conflict('This pick was forfeited. The commissioner can restore it first.');

    if (!commish) {
      if (!viewer.teamId) throw forbidden('Only the team that owns this pick can use it.');
      if (pick.currentOwnerId !== viewer.teamId) throw forbidden(`This pick belongs to ${pick.currentOwner.name}.`);
      const settings = await tx.leagueSettings.findUnique({ where: { id: 1 }, select: { isDraftOpen: true } });
      if (!settings?.isDraftOpen) throw conflict('The draft is paused.');
      const board = await tx.draftPick.findMany({ where: { year: pick.year }, select: { id: true, pickNumber: true, playerId: true, forfeitedAt: true } });
      const clock = clockState(board);
      if (clock.kind === 'unordered') throw conflict("The draft order isn't set yet.");
      if (clock.kind !== 'on' || clock.pick.id !== pick.id) throw conflict("It isn't this pick's turn yet.");
    }

    const player = await tx.player.findUnique({ where: { id: input.playerId } });
    if (!player) throw notFound('That player does not exist.');
    const name = `${player.firstName} ${player.lastName}`;
    if (player.teamId) throw conflict(`${name} is already on a team.`);
    if (player.status === 'RETIRED') throw conflict(`${name} is retired.`);

    const trades = (await loadLiveTrades(tx, now)).filter((t) => t.assets.some((a) => a.draftPickId === pick.id));
    const held = trades.some((t) => t.approvals.every((a) => a.status === 'APPROVED'));
    if (held && !commish) {
      throw conflict(
        `${pickTradeName(pick, pick.originalOwner.name)} is in a trade every team has approved. It can be used once that trade completes or expires, or the commissioner can make this pick.`,
      );
    }
    const released = await cancelConflictingTrades(tx, { playerIds: [], pickIds: [pick.id], teamId: pick.currentOwnerId, exceptTradeId: '', now, reason: 'PICK_USED' });

    await tx.draftPick.update({ where: { id: pick.id }, data: { playerId: player.id, pickTime: now } });
    await tx.player.update({ where: { id: player.id }, data: { teamId: pick.currentOwnerId, level: null, status: 'ACTIVE', il60UnlockDate: null } });
    await logTransaction(tx, {
      type: 'DRAFT',
      playerId: player.id,
      draftPickId: pick.id,
      teamId: pick.currentOwnerId,
      actorUserId: viewer.id,
      from: { teamId: null, level: player.level, status: player.status },
      to: { teamId: pick.currentOwnerId, level: null, status: 'ACTIVE' },
      details: `Drafted in Round ${pick.round}, Pick ${pick.pickNumber}`,
    });
    await recomputeLocks(tx, { playerIds: released.playerIds, pickIds: [...released.pickIds, pick.id] }, now);
    return { cancelledTrades: trades.length };
  });
}

/** Commissioner only: put the player back in the pool and clear the pick, as if it never happened. */
export async function undoPick(viewer: Viewer, input: { draftPickId: string }, now: Date = new Date()) {
  if (!isCommish(viewer)) throw forbidden('Only the commissioner can undo a pick.');
  return tradeTransaction(now, async (tx) => {
    const pick = await tx.draftPick.findUnique({ where: { id: input.draftPickId } });
    if (!pick) throw notFound('That pick does not exist.');
    if (!pick.playerId) throw badRequest('No player has been drafted with this pick.');

    // Undo is for a mistaken pick, fixed straight away. Once the player has moved on, taking him
    // back would undo more than the pick (owner, 2026-12-23): use roster moves instead.
    const player = await tx.player.findUniqueOrThrow({ where: { id: pick.playerId } });
    const name = `${player.firstName} ${player.lastName}`;
    if (player.teamId !== pick.currentOwnerId) throw conflict(`${name} has been traded since the pick. Use roster moves instead.`);
    if (player.level !== null) throw conflict(`${name} has been placed since the pick. Use roster moves instead.`);
    if ((await loadLiveTrades(tx, now)).some((t) => t.assets.some((a) => a.playerId === player.id)))
      throw conflict(`${name} is in a pending trade. It has to be withdrawn or declined before the pick can be undone.`);

    await tx.player.update({ where: { id: pick.playerId }, data: { teamId: null } });
    await tx.draftPick.update({ where: { id: pick.id }, data: { playerId: null, pickTime: null } });
    // A mistaken pick shouldn't show in league history.
    await tx.transaction.deleteMany({ where: { type: 'DRAFT', draftPickId: pick.id, playerId: pick.playerId } });
  });
}

/**
 * Commissioner only: dock a pick as a punishment. Offers that include it are cancelled,
 * including one every team has approved, since it could never complete now.
 */
export async function forfeitPick(viewer: Viewer, input: { draftPickId: string; reason: string }, now: Date = new Date()) {
  if (!isCommish(viewer)) throw forbidden('Only the commissioner can dock a pick.');
  const reason = input.reason.trim();
  if (!reason) throw badRequest('Give a reason for docking the pick.');
  return tradeTransaction(now, async (tx) => {
    const pick = await tx.draftPick.findUnique({ where: { id: input.draftPickId }, include: { originalOwner: { select: { name: true } } } });
    if (!pick) throw notFound('That pick does not exist.');
    if (pick.playerId) throw conflict('This pick has already been used.');
    if (pick.forfeitedAt) throw conflict('This pick is already forfeited.');

    const released = await cancelConflictingTrades(tx, { playerIds: [], pickIds: [pick.id], teamId: pick.currentOwnerId, exceptTradeId: '', now, reason: 'PICK_FORFEITED' });
    await tx.draftPick.update({ where: { id: pick.id }, data: { forfeitedAt: now, forfeitReason: reason } });
    await logTransaction(tx, {
      type: 'FORFEIT_PICK',
      draftPickId: pick.id,
      teamId: pick.currentOwnerId,
      actorUserId: viewer.id,
      details: `${pickTradeName(pick, pick.originalOwner.name)} forfeited: ${reason}`,
    });
    await recomputeLocks(tx, { playerIds: released.playerIds, pickIds: [...released.pickIds, pick.id] }, now);
  });
}

/** Commissioner only: give a docked pick back. If its turn has passed, it's on the clock again. */
export async function restorePick(viewer: Viewer, input: { draftPickId: string }, now: Date = new Date()) {
  if (!isCommish(viewer)) throw forbidden('Only the commissioner can restore a pick.');
  return tradeTransaction(now, async (tx) => {
    const pick = await tx.draftPick.findUnique({ where: { id: input.draftPickId }, include: { originalOwner: { select: { name: true } } } });
    if (!pick) throw notFound('That pick does not exist.');
    if (!pick.forfeitedAt) throw conflict('This pick is not forfeited.');

    await tx.draftPick.update({ where: { id: pick.id }, data: { forfeitedAt: null, forfeitReason: null } });
    await logTransaction(tx, {
      type: 'RESTORE_PICK',
      draftPickId: pick.id,
      teamId: pick.currentOwnerId,
      actorUserId: viewer.id,
      details: `${pickTradeName(pick, pick.originalOwner.name)} restored`,
    });
  });
}
