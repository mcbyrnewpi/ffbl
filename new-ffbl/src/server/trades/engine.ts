// The trade engine: propose, approve (and execute), decline or withdraw. Routes handle
// identity and HTTP; this owns the rules. Every action ends by recomputing locks for
// everything it touched (see locks.ts), so no action sets or clears a lock by hand.
//
// Step 4d.1 moved this out of the routes with the same behaviour, apart from the lock
// fixes (T1–T4). 4d.2 added the corresponding-move rules (S2, see moves.ts)
// and one live commitment per asset (T7, see commitments.ts). 4d.3 made actions run one at
// a time and expire overdue offers (T5, T6, see transaction.ts). 4e added a level for each
// incoming player (placements, R5) and checks each team's own limits when it commits.
import { ApprovalStatus, Prisma, TradeCancelReason, TradeStatus } from '@prisma/client';
import { badRequest, conflict, forbidden, notFound } from '@/server/http';
import { checkLimits, countRoster } from '@/server/roster/limits';
import { assertNotCommitted, assertOwned, cancelConflictingTrades } from './commitments';
import { recomputeLocks, tradeLockIds } from './locks';
import { applyMoves, applyPlacements, findMoveProblem } from './moves';
import { pickSpot, pickTradeName } from '@/lib/picks';
import { loadDraftSlots } from '@/server/draft/order';
import { projectRoster } from './projection';
import {
  movePlayerIds,
  readStoredMoves,
  type CorrespondingMoves,
  type CorrespondingMovesInput,
  type TradeAssetInput,
} from './schemas';
import { tradeTransaction } from './transaction';
import { logTransaction } from '@/server/transactions/log';
import { loadLeagueState } from '@/server/season/load';
import { deadlinePassed } from '@/server/season/state';

/** Who is acting: the signed-in user and their team (routes check primary-manager status). */
export type Actor = { userId: string; teamId: string };

type Moves = CorrespondingMovesInput | null | undefined;

export type ProposeInput = {
  initiatingTeamId: string;
  assets: TradeAssetInput[];
  /** 0, null or missing: never expires. */
  expiresInDays?: number | null;
  correspondingMoves?: Moves;
  counteringTradeId?: string | null;
  /** A note to the other teams, already trimmed (NoteSchema); kept as the trade's first comment. */
  note?: string | null;
};

const DAY_MS = 24 * 60 * 60 * 1000;

/** Store moves as SQL NULL when there are none, never JSON null. */
const movesJson = (moves: CorrespondingMoves) =>
  movePlayerIds(moves).length > 0 || moves.placements.length > 0 ? (moves as Prisma.InputJsonValue) : Prisma.DbNull;

type AssetSides = Pick<TradeAssetInput, 'fromTeamId' | 'toTeamId' | 'playerId'>;
const playersTo = (assets: AssetSides[], teamId: string) => assets.flatMap((a) => (a.toTeamId === teamId && a.playerId ? [a.playerId] : []));
const playersFrom = (assets: AssetSides[], teamId: string) => assets.flatMap((a) => (a.fromTeamId === teamId && a.playerId ? [a.playerId] : []));

/**
 * The acting team's own roster after the trade and its moves, against the limits. Checked
 * when a team commits, so it hears about it then. Other teams' rosters can change while an
 * offer waits, so execution checks every team again.
 */
async function findLimitProblem(tx: Prisma.TransactionClient, teamId: string, moves: CorrespondingMoves, assets: AssetSides[]) {
  const settings = await tx.leagueSettings.findUnique({ where: { id: 1 } });
  if (!settings?.enforceRosterLimits) return null;
  const select = { id: true, level: true, status: true } as const;
  const roster = await tx.player.findMany({ where: { teamId }, select });
  const incoming = await tx.player.findMany({ where: { id: { in: playersTo(assets, teamId) } }, select });
  const after = projectRoster({ roster, incoming, outgoingIds: playersFrom(assets, teamId), moves });
  const over = checkLimits(countRoster(after), settings);
  return over.length ? `After this trade your roster would be over a limit: ${over.join(' ')} Add corresponding moves to make room.` : null;
}

/** Display name only, never the email: processed trades are public. */
async function actorName(tx: Prisma.TransactionClient, userId: string) {
  return (await tx.user.findUnique({ where: { id: userId }, select: { name: true } }))?.name ?? null;
}

async function assertBeforeDeadline(tx: Prisma.TransactionClient, now: Date, message: string) {
  if (deadlinePassed(await loadLeagueState(tx), now)) throw forbidden(message);
}

/** Once every team has approved, no one backs out (owner, 2026-12-21). */
const HELD_NO_BACKING_OUT =
  'Every team has approved this trade, so it can no longer be withdrawn, declined or countered. It completes once the moves are made, or expires.';

/** Why a trade that isn't pending can't be acted on. */
const closed = (status: TradeStatus) =>
  conflict(status === TradeStatus.EXPIRED ? 'This offer has expired.' : `This trade is already ${status}.`);


/** The names as they are now, one per asset in order, so old trades read as they happened. A pick's name carries its draft position. */
async function nameSnapshots(
  tx: Prisma.TransactionClient,
  assets: Pick<TradeAssetInput, 'fromTeamId' | 'toTeamId' | 'playerId' | 'draftPickId'>[],
) {
  const teams = await tx.team.findMany({
    where: { id: { in: assets.flatMap((a) => [a.fromTeamId, a.toTeamId]) } },
    select: { id: true, name: true },
  });
  const players = await tx.player.findMany({
    where: { id: { in: assets.flatMap((a) => (a.playerId ? [a.playerId] : [])) } },
    select: { id: true, firstName: true, lastName: true },
  });
  const picks = await tx.draftPick.findMany({
    where: { id: { in: assets.flatMap((a) => (a.draftPickId ? [a.draftPickId] : [])) } },
    include: { originalOwner: { select: { name: true } } },
  });
  const teamName = new Map(teams.map((t) => [t.id, t.name]));
  const playerName = new Map(players.map((p) => [p.id, `${p.firstName} ${p.lastName}`]));
  // The position as both sides saw it, estimate included (owner, 2026-12-29).
  const slots = picks.length > 0 ? await loadDraftSlots(tx) : null;
  const pickName = new Map(picks.map((p) => [p.id, pickTradeName(p, p.originalOwner.name, pickSpot(p, slots))]));

  return assets.map((a) => ({
    fromTeamNameSnapshot: teamName.get(a.fromTeamId) ?? 'Unknown Team',
    toTeamNameSnapshot: teamName.get(a.toTeamId) ?? 'Unknown Team',
    playerNameSnapshot: a.playerId ? (playerName.get(a.playerId) ?? null) : null,
    pickNameSnapshot: a.draftPickId ? (pickName.get(a.draftPickId) ?? null) : null,
  }));
}

// ---------------------------------------------------------------------------------
// Propose (and counter)
// ---------------------------------------------------------------------------------

export async function proposeTrade(actor: Actor, input: ProposeInput, now: Date = new Date()) {
  const { initiatingTeamId, assets, counteringTradeId } = input;
  const correspondingMoves = readStoredMoves(input.correspondingMoves);
  if (actor.teamId !== initiatingTeamId) throw forbidden('You can only propose trades for your own team.');
  if (!assets.some((a) => a.fromTeamId === initiatingTeamId || a.toTeamId === initiatingTeamId)) {
    throw badRequest('The proposing team must be part of the trade.');
  }

  const expiresAt = input.expiresInDays ? new Date(now.getTime() + input.expiresInDays * DAY_MS) : null;
  const teamIds = [...new Set(assets.flatMap((a) => [a.fromTeamId, a.toTeamId]))];
  const playerIds = [...new Set(assets.flatMap((a) => (a.playerId ? [a.playerId] : [])))];
  const pickIds = [...new Set(assets.flatMap((a) => (a.draftPickId ? [a.draftPickId] : [])))];

  return tradeTransaction(now, async (tx) => {
    await assertBeforeDeadline(tx, now, 'The FFBL trade deadline has passed. No new trades can be proposed at this time.');
    const proposerName = await actorName(tx, actor.userId);
    const touched = { playerIds: new Set(playerIds), pickIds: new Set(pickIds) };
    for (const id of movePlayerIds(correspondingMoves)) touched.playerIds.add(id);

    // Every team needs a primary manager to answer.
    const managers = await tx.user.findMany({
      where: { teamId: { in: teamIds }, isPrimaryManager: true },
      select: { teamId: true },
    });
    const teams = await tx.team.findMany({ where: { id: { in: teamIds } }, select: { id: true, name: true } });
    const teamName = new Map(teams.map((t) => [t.id, t.name]));
    for (const teamId of teamIds) {
      if (!teamName.has(teamId)) throw badRequest('A team in this trade does not exist.');
      if (!managers.some((m) => m.teamId === teamId)) {
        throw conflict(`Cannot propose trade: ${teamName.get(teamId)} has no primary manager.`);
      }
    }

    await assertOwned(tx, assets);
    const moveProblem =
      (await findMoveProblem(tx, {
        teamId: initiatingTeamId,
        moves: correspondingMoves,
        tradedPlayerIds: new Set(playerIds),
        incomingPlayerIds: playersTo(assets, initiatingTeamId),
        now,
      })) ?? (await findLimitProblem(tx, initiatingTeamId, correspondingMoves, assets));
    if (moveProblem) throw badRequest(moveProblem);

    // A counter closes the original as COUNTERED and records it as the countering
    // team's response (PLAN T8). The new trade links back to it.
    if (counteringTradeId) {
      const original = await tx.trade.findUnique({
        where: { id: counteringTradeId },
        include: { assets: true, approvals: true },
      });
      const involved =
        original &&
        (original.initiatingTeamId === initiatingTeamId ||
          original.assets.some((a) => a.fromTeamId === initiatingTeamId || a.toTeamId === initiatingTeamId));
      if (!involved) throw forbidden('You can only counter a trade your team is part of.');
      if (original.status !== TradeStatus.PENDING) throw closed(original.status);
      if (fullyApproved(original)) throw conflict(HELD_NO_BACKING_OUT);

      await tx.trade.update({
        where: { id: original.id },
        data: { status: TradeStatus.CANCELLED, cancelReason: TradeCancelReason.COUNTERED, cancelledByTeamId: initiatingTeamId, closedAt: now },
      });
      await tx.tradeApproval.updateMany({
        where: { tradeId: original.id, teamId: initiatingTeamId, status: ApprovalStatus.PENDING },
        data: { status: ApprovalStatus.REJECTED, decidedByUserId: actor.userId, decidedByName: proposerName, respondedAt: now },
      });
      const originalIds = tradeLockIds(original);
      originalIds.playerIds.forEach((id) => touched.playerIds.add(id));
      originalIds.pickIds.forEach((id) => touched.pickIds.add(id));
    }

    // After a counter closes its original, so the original's own assets are free again.
    const proposerMoveIds = movePlayerIds(correspondingMoves);
    await assertNotCommitted(tx, { actingTeamId: initiatingTeamId, playerIds: [...playerIds, ...proposerMoveIds], pickIds, now });

    const snapshots = await nameSnapshots(tx, assets);

    const trade = await tx.trade.create({
      data: {
        initiatingTeamId,
        proposedByUserId: actor.userId,
        proposedByName: proposerName,
        counteredFromTradeId: counteringTradeId || null,
        expiresAt,
        status: TradeStatus.PENDING,
        assets: {
          create: assets.map((a, i) => ({
            fromTeamId: a.fromTeamId,
            toTeamId: a.toTeamId,
            playerId: a.playerId || null,
            draftPickId: a.draftPickId || null,
            ...snapshots[i],
          })),
        },
      },
    });

    if (input.note) await tx.tradeComment.create({ data: { tradeId: trade.id, userId: actor.userId, content: input.note } });

    // One approval per team (PLAN DB5). Proposing is the proposing team's approval,
    // and carries its corresponding moves.
    await tx.tradeApproval.createMany({
      data: teamIds.map((teamId) => {
        const isProposer = teamId === initiatingTeamId;
        return {
          tradeId: trade.id,
          teamId,
          status: isProposer ? ApprovalStatus.APPROVED : ApprovalStatus.PENDING,
          decidedByUserId: isProposer ? actor.userId : null,
          decidedByName: isProposer ? proposerName : null,
          respondedAt: isProposer ? now : null,
          correspondingMoves: isProposer ? movesJson(correspondingMoves) : Prisma.DbNull,
        };
      }),
    });

    const own = assets.filter((a) => a.fromTeamId === initiatingTeamId);
    const released = await cancelConflictingTrades(tx, {
      teamId: initiatingTeamId,
      playerIds: [...own.flatMap((a) => (a.playerId ? [a.playerId] : [])), ...proposerMoveIds],
      pickIds: own.flatMap((a) => (a.draftPickId ? [a.draftPickId] : [])),
      exceptTradeId: trade.id,
      now,
    });
    released.playerIds.forEach((id) => touched.playerIds.add(id));
    released.pickIds.forEach((id) => touched.pickIds.add(id));

    await recomputeLocks(tx, touched, now);
    return tx.trade.findUniqueOrThrow({ where: { id: trade.id }, include: { assets: true, approvals: true } });
  });
}

// ---------------------------------------------------------------------------------
// Approve, and execute once every team has approved
// ---------------------------------------------------------------------------------

/** A team whose moves or roster keep a fully approved trade from going through. */
export type StuckTeam = { teamId: string; teamName: string; problem: string };

export type ApproveResult = {
  status: string;
  executed: boolean;
  /** Teams newly asked to adjust their roster: the route emails them. */
  alerted?: StuckTeam[];
  /** When a held trade now expires. */
  expiresAt?: Date | null;
};

const HOLD_MS = 24 * 60 * 60 * 1000;

type TradeWithParts = Prisma.TradeGetPayload<{ include: { approvals: true; assets: true } }>;

const names = (teams: { teamName: string }[]) => teams.map((t) => t.teamName).join(' and ');

/** Every team in a fully approved trade, checked as it stands now. Problems first, in approval order. */
export async function stuckTeams(tx: Prisma.TransactionClient, trade: TradeWithParts, now: Date): Promise<StuckTeam[]> {
  const tradedPlayerIds = new Set(trade.assets.flatMap((a) => (a.playerId ? [a.playerId] : [])));
  const teams = await tx.team.findMany({ where: { id: { in: trade.approvals.map((a) => a.teamId) } }, select: { id: true, name: true } });
  const stuck: StuckTeam[] = [];
  for (const approval of trade.approvals) {
    const moves = readStoredMoves(approval.correspondingMoves);
    const problem =
      (await findMoveProblem(tx, { teamId: approval.teamId, moves, tradedPlayerIds, incomingPlayerIds: playersTo(trade.assets, approval.teamId), now })) ??
      (await findLimitProblem(tx, approval.teamId, moves, trade.assets));
    if (problem) stuck.push({ teamId: approval.teamId, teamName: teams.find((t) => t.id === approval.teamId)?.name ?? 'A team', problem });
  }
  return stuck;
}

/** Whether every team has approved: from then on the trade completes or expires, and no one can back out. */
const fullyApproved = (trade: { approvals: { status: string }[] }) => trade.approvals.every((a) => a.status === ApprovalStatus.APPROVED);

/**
 * Every team has approved. Execute the trade, or, if a team's moves or roster no longer
 * work (rosters change while an offer waits), hold it: that team is alerted once and the
 * offer expires 24 hours later unless it fixes them (owner, 2026-12-21).
 */
async function completeOrHold(
  tx: Prisma.TransactionClient,
  tradeId: string,
  touched: { playerIds: Set<string>; pickIds: Set<string> },
  now: Date,
): Promise<ApproveResult> {
  const trade = await tx.trade.findUniqueOrThrow({ where: { id: tradeId }, include: { approvals: true, assets: true } });

  // An asset that has gone can't be fixed with moves, so that stops the trade outright (PLAN T6).
  await assertOwned(tx, trade.assets);

  const stuck = await stuckTeams(tx, trade, now);
  if (stuck.length > 0) {
    const alerted = stuck.filter((t) => !trade.approvals.find((a) => a.teamId === t.teamId)?.blockedAt);
    for (const approval of trade.approvals) {
      const isStuck = stuck.some((t) => t.teamId === approval.teamId);
      const blockedAt = isStuck ? (approval.blockedAt ?? now) : null;
      if (blockedAt?.getTime() !== approval.blockedAt?.getTime()) {
        await tx.tradeApproval.update({ where: { id: approval.id }, data: { blockedAt } });
      }
    }
    let expiresAt = trade.expiresAt;
    if (alerted.length > 0) {
      expiresAt = new Date(now.getTime() + HOLD_MS);
      await tx.trade.update({ where: { id: trade.id }, data: { expiresAt } });
    }
    await recomputeLocks(tx, touched, now);
    const whose = stuck.length > 1 ? 'their rosters' : 'its roster';
    return { status: `Waiting on ${names(stuck)} to adjust ${whose}.`, executed: false, alerted, expiresAt };
  }

  // A. Each team's corresponding moves, checked just above.
  // Each team's entries name the manager who approved for it.
  const actorFor = (teamId: string) => trade.approvals.find((a) => a.teamId === teamId)?.decidedByUserId ?? null;
  const teamMoves = trade.approvals.map((a) => ({
    teamId: a.teamId,
    moves: readStoredMoves(a.correspondingMoves),
    ctx: { tradeId: trade.id, actorUserId: a.decidedByUserId ?? null },
  }));
  for (const { teamId, moves, ctx } of teamMoves) await applyMoves(tx, teamId, moves, now, ctx);

  // B. Traded players and picks change hands, recorded under today's names.
  const snapshots = await nameSnapshots(tx, trade.assets);
  for (const [i, stored] of trade.assets.entries()) {
    const asset = { ...stored, ...snapshots[i] };
    await tx.tradeAsset.update({ where: { id: asset.id }, data: snapshots[i] });
    if (asset.playerId) {
      await tx.player.update({ where: { id: asset.playerId }, data: { teamId: asset.toTeamId } });
      await logTransaction(tx, {
        type: 'TRADE',
        playerId: asset.playerId,
        teamId: asset.toTeamId,
        tradeId: trade.id,
        actorUserId: actorFor(asset.toTeamId),
        from: { teamId: asset.fromTeamId },
        to: { teamId: asset.toTeamId },
        details: `Traded from ${asset.fromTeamNameSnapshot} to ${asset.toTeamNameSnapshot}`,
      });
    }
    if (asset.draftPickId) {
      await tx.draftPick.update({ where: { id: asset.draftPickId }, data: { currentOwnerId: asset.toTeamId } });
      await logTransaction(tx, {
        type: 'TRADE',
        draftPickId: asset.draftPickId,
        teamId: asset.toTeamId,
        tradeId: trade.id,
        actorUserId: actorFor(asset.toTeamId),
        from: { teamId: asset.fromTeamId },
        to: { teamId: asset.toTeamId },
        details: `Acquired ${asset.pickNameSnapshot || 'Draft Pick'} via trade from ${asset.fromTeamNameSnapshot}.`,
      });
    }
  }

  // Each team's incoming players go to the levels it chose, now they're on its roster.
  for (const { teamId, moves, ctx } of teamMoves) await applyPlacements(tx, teamId, moves, ctx);

  // C. Close the trade, then release its locks (other live trades may still hold some).
  await tx.trade.update({ where: { id: trade.id }, data: { status: TradeStatus.PROCESSED, closedAt: now } });
  await tx.tradeApproval.updateMany({ where: { tradeId: trade.id }, data: { blockedAt: null } });
  await recomputeLocks(tx, touched, now);

  // D. Roster limits after the trade, as a safety net: the checks above should already
  // have caught this. The whole transaction rolls back if any team is over.
  const settings = await tx.leagueSettings.findUnique({ where: { id: 1 } });
  if (!settings) throw new Error('League settings not found.');
  if (settings.enforceRosterLimits) {
    const teams = await tx.team.findMany({
      where: { id: { in: trade.assets.flatMap((a) => [a.fromTeamId, a.toTeamId]) } },
      select: { name: true, players: { select: { level: true, status: true } } },
    });
    for (const team of teams) {
      const over = checkLimits(countRoster(team.players), settings);
      if (over.length) throw conflict(`${team.name} would be over a roster limit: ${over.join(' ')}`);
    }
  }

  return { status: 'Trade successfully processed!', executed: true };
}

/** The acting team's own moves and roster, checked before it commits them. */
async function assertOwnMovesWork(tx: Prisma.TransactionClient, trade: TradeWithParts, teamId: string, moves: CorrespondingMoves, now: Date) {
  const tradedPlayerIds = new Set(trade.assets.flatMap((a) => (a.playerId ? [a.playerId] : [])));
  const problem =
    (await findMoveProblem(tx, { teamId, moves, tradedPlayerIds, incomingPlayerIds: playersTo(trade.assets, teamId), now })) ??
    (await findLimitProblem(tx, teamId, moves, trade.assets));
  if (problem) throw badRequest(problem);
}

/** Commit a team's side and moves: it must still own them and not have promised them elsewhere. */
async function commitSide(tx: Prisma.TransactionClient, trade: TradeWithParts, teamId: string, moves: CorrespondingMoves, now: Date) {
  const ownAssets = trade.assets.filter((a) => a.fromTeamId === teamId);
  const committing = {
    playerIds: [...ownAssets.flatMap((a) => (a.playerId ? [a.playerId] : [])), ...movePlayerIds(moves)],
    pickIds: ownAssets.flatMap((a) => (a.draftPickId ? [a.draftPickId] : [])),
  };
  await assertOwned(tx, ownAssets);
  await assertNotCommitted(tx, { ...committing, actingTeamId: teamId, exceptTradeId: trade.id, now });
  return committing;
}

async function releaseRivals(
  tx: Prisma.TransactionClient,
  committing: { playerIds: string[]; pickIds: string[] },
  teamId: string,
  tradeId: string,
  touched: { playerIds: Set<string>; pickIds: Set<string> },
  now: Date,
) {
  const released = await cancelConflictingTrades(tx, { ...committing, teamId, exceptTradeId: tradeId, now });
  released.playerIds.forEach((id) => touched.playerIds.add(id));
  released.pickIds.forEach((id) => touched.pickIds.add(id));
}

export async function approveTrade(
  actor: Actor,
  input: { tradeId: string; correspondingMoves?: Moves },
  now: Date = new Date(),
): Promise<ApproveResult> {
  const { tradeId } = input;
  const ownMoves = readStoredMoves(input.correspondingMoves);

  return tradeTransaction(now, async (tx) => {
    await assertBeforeDeadline(tx, now, 'The FFBL trade deadline has passed. Pending trades can no longer be approved.');

    const trade = await tx.trade.findUnique({ where: { id: tradeId }, include: { approvals: true, assets: true } });
    if (!trade) throw notFound('Trade not found.');
    if (trade.status !== TradeStatus.PENDING) throw closed(trade.status);

    const approval = trade.approvals.find((a) => a.teamId === actor.teamId);
    if (!approval) throw forbidden('Your team is not part of this trade.');
    if (approval.status === ApprovalStatus.APPROVED) throw conflict('Your team has already approved this trade.');

    await assertOwnMovesWork(tx, trade, actor.teamId, ownMoves, now);
    const committing = await commitSide(tx, trade, actor.teamId, ownMoves, now);

    await tx.tradeApproval.update({
      where: { id: approval.id },
      data: {
        status: ApprovalStatus.APPROVED,
        decidedByUserId: actor.userId,
        decidedByName: await actorName(tx, actor.userId),
        respondedAt: now,
        correspondingMoves: movesJson(ownMoves),
      },
    });

    const touched = tradeLockIds(trade, [ownMoves]);
    await releaseRivals(tx, committing, actor.teamId, trade.id, touched, now);
    const allApproved = trade.approvals.every((a) => a.id === approval.id || a.status === ApprovalStatus.APPROVED);
    if (!allApproved) {
      await recomputeLocks(tx, touched, now);
      return { status: 'Response recorded. Waiting on other managers.', executed: false };
    }

    const result = await completeOrHold(tx, trade.id, touched, now);
    return result.executed ? result : { ...result, status: `Approved. ${result.status}` };
  });
}

/**
 * A team in a fully approved trade updates its moves, or confirms them after making room
 * elsewhere. The trade then completes, or stays held for whichever team is still stuck.
 */
export async function updateMoves(
  actor: Actor,
  input: { tradeId: string; correspondingMoves?: Moves },
  now: Date = new Date(),
): Promise<ApproveResult> {
  const { tradeId } = input;
  const moves = readStoredMoves(input.correspondingMoves);

  return tradeTransaction(now, async (tx) => {
    // No trade unless it is complete by the deadline (owner, 2026-12-21).
    await assertBeforeDeadline(tx, now, 'The FFBL trade deadline has passed, so this trade can no longer be completed.');

    const trade = await tx.trade.findUnique({ where: { id: tradeId }, include: { approvals: true, assets: true } });
    if (!trade) throw notFound('Trade not found.');
    if (trade.status !== TradeStatus.PENDING) throw closed(trade.status);
    const approval = trade.approvals.find((a) => a.teamId === actor.teamId);
    if (!approval) throw forbidden('Your team is not part of this trade.');
    if (!fullyApproved(trade)) throw conflict('This trade is still waiting on approvals. Approve it instead.');

    await assertOwnMovesWork(tx, trade, actor.teamId, moves, now);
    const committing = await commitSide(tx, trade, actor.teamId, moves, now);
    await tx.tradeApproval.update({ where: { id: approval.id }, data: { correspondingMoves: movesJson(moves), blockedAt: null } });

    // The old moves and the new ones: players dropped from the moves are free again.
    const touched = tradeLockIds(trade, [moves]);
    await releaseRivals(tx, committing, actor.teamId, trade.id, touched, now);
    return completeOrHold(tx, trade.id, touched, now);
  });
}

// ---------------------------------------------------------------------------------
// Decline (a receiving team) or withdraw (the proposer)
// ---------------------------------------------------------------------------------

export async function declineTrade(
  actor: Actor,
  input: { tradeId: string },
  now: Date = new Date(),
): Promise<{ status: string; tradeId: string; withdrawn: boolean }> {
  const { tradeId } = input;

  return tradeTransaction(now, async (tx) => {
    const trade = await tx.trade.findUnique({ where: { id: tradeId }, include: { approvals: true, assets: true } });
    if (!trade) throw notFound('Trade not found.');
    if (trade.status !== TradeStatus.PENDING) throw closed(trade.status);

    const isProposer = trade.initiatingTeamId === actor.teamId;
    const approval = trade.approvals.find((a) => a.teamId === actor.teamId);
    if (!isProposer && !approval) throw forbidden('You are not part of this trade.');
    if (fullyApproved(trade)) throw conflict(HELD_NO_BACKING_OUT);

    if (approval && !isProposer) {
      await tx.tradeApproval.update({
        where: { id: approval.id },
        data: { status: ApprovalStatus.REJECTED, decidedByUserId: actor.userId, decidedByName: await actorName(tx, actor.userId), respondedAt: now },
      });
    }

    await tx.trade.update({
      where: { id: tradeId },
      data: {
        status: TradeStatus.CANCELLED,
        cancelReason: isProposer ? TradeCancelReason.WITHDRAWN : TradeCancelReason.DECLINED,
        cancelledByTeamId: actor.teamId,
        closedAt: now,
      },
    });

    await recomputeLocks(tx, tradeLockIds(trade), now);
    return {
      status: isProposer ? 'Trade successfully cancelled.' : 'Trade successfully rejected.',
      tradeId,
      withdrawn: isProposer,
    };
  });
}
