// The trade engine: propose, approve (and execute), decline or withdraw. Routes handle
// identity and HTTP; this owns the rules. Every action ends by recomputing locks for
// everything it touched (see locks.ts), so no action sets or clears a lock by hand.
//
// Step 4d.1 moved this out of the routes with the same behaviour, apart from the lock
// fixes (T1–T4). Rule enforcement (S2, T7) and execution integrity (T5, T6, R2, R5)
// come in 4d.2 and 4d.3.
import { ApprovalStatus, Prisma, TradeCancelReason, TradeStatus, type TransType } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { badRequest, conflict, forbidden, notFound } from '@/server/http';
import { recomputeLocks, tradeLockIds } from './locks';
import { movePlayerIds, readStoredMoves, type CorrespondingMoves, type TradeAssetInput } from './schemas';

/** Who is acting: the signed-in user and their team (routes check primary-manager status). */
export type Actor = { userId: string; teamId: string };

type Moves = CorrespondingMoves | null | undefined;

export type ProposeInput = {
  initiatingTeamId: string;
  assets: TradeAssetInput[];
  /** 0, null or missing: never expires. */
  expiresInDays?: number | null;
  correspondingMoves?: Moves;
  counteringTradeId?: string | null;
};

const DAY_MS = 24 * 60 * 60 * 1000;

/** Store moves as SQL NULL when there are none, never JSON null. */
const movesJson = (moves: Moves) =>
  moves && movePlayerIds(moves).length > 0 ? (moves as Prisma.InputJsonValue) : Prisma.DbNull;

/** Display name only, never the email: processed trades are public. */
async function actorName(tx: Prisma.TransactionClient, userId: string) {
  return (await tx.user.findUnique({ where: { id: userId }, select: { name: true } }))?.name ?? null;
}

async function assertBeforeDeadline(tx: Prisma.TransactionClient, now: Date, message: string) {
  const settings = await tx.leagueSettings.findUnique({ where: { id: 1 }, select: { tradeDeadline: true } });
  if (settings?.tradeDeadline && now > settings.tradeDeadline) throw forbidden(message);
}

const ordinal = (n: number) => ['st', 'nd', 'rd'][(((n + 90) % 100) - 10) % 10 - 1] || 'th';

// ---------------------------------------------------------------------------------
// Propose (and counter)
// ---------------------------------------------------------------------------------

export async function proposeTrade(actor: Actor, input: ProposeInput, now: Date = new Date()) {
  const { initiatingTeamId, assets, correspondingMoves, counteringTradeId } = input;
  if (actor.teamId !== initiatingTeamId) throw forbidden('You can only propose trades for your own team.');
  if (!assets.some((a) => a.fromTeamId === initiatingTeamId || a.toTeamId === initiatingTeamId)) {
    throw badRequest('The proposing team must be part of the trade.');
  }

  const expiresAt = input.expiresInDays ? new Date(now.getTime() + input.expiresInDays * DAY_MS) : null;
  const teamIds = [...new Set(assets.flatMap((a) => [a.fromTeamId, a.toTeamId]))];
  const playerIds = [...new Set(assets.flatMap((a) => (a.playerId ? [a.playerId] : [])))];
  const pickIds = [...new Set(assets.flatMap((a) => (a.draftPickId ? [a.draftPickId] : [])))];

  return prisma.$transaction(async (tx) => {
    await assertBeforeDeadline(tx, now, 'The FFBL trade deadline has passed. No new trades can be proposed at this time.');
    const proposerName = await actorName(tx, actor.userId);
    const touched = { playerIds: new Set(playerIds), pickIds: new Set(pickIds) };
    for (const id of movePlayerIds(correspondingMoves ?? { drops: [], levelChanges: [], statusChanges: [] })) touched.playerIds.add(id);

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
      if (original.status !== TradeStatus.PENDING) throw conflict(`That trade is already ${original.status}.`);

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

    // Name snapshots, so old trades read as they happened.
    const players = await tx.player.findMany({ where: { id: { in: playerIds } }, select: { id: true, firstName: true, lastName: true } });
    const playerName = new Map(players.map((p) => [p.id, `${p.firstName} ${p.lastName}`]));
    const picks = await tx.draftPick.findMany({ where: { id: { in: pickIds } }, include: { originalOwner: { select: { name: true } } } });
    const pickName = new Map(picks.map((p) => [p.id, `${p.year} ${p.round}${ordinal(p.round)} Round Pick (${p.originalOwner.name})`]));

    const trade = await tx.trade.create({
      data: {
        initiatingTeamId,
        proposedByUserId: actor.userId,
        proposedByName: proposerName,
        counteredFromTradeId: counteringTradeId || null,
        expiresAt,
        status: TradeStatus.PENDING,
        assets: {
          create: assets.map((a) => ({
            fromTeamId: a.fromTeamId,
            toTeamId: a.toTeamId,
            playerId: a.playerId || null,
            draftPickId: a.draftPickId || null,
            fromTeamNameSnapshot: teamName.get(a.fromTeamId) ?? 'Unknown Team',
            toTeamNameSnapshot: teamName.get(a.toTeamId) ?? 'Unknown Team',
            playerNameSnapshot: a.playerId ? (playerName.get(a.playerId) ?? null) : null,
            pickNameSnapshot: a.draftPickId ? (pickName.get(a.draftPickId) ?? null) : null,
          })),
        },
      },
    });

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

    await recomputeLocks(tx, touched, now);
    return tx.trade.findUniqueOrThrow({ where: { id: trade.id }, include: { assets: true, approvals: true } });
  });
}

// ---------------------------------------------------------------------------------
// Approve, and execute once every team has approved
// ---------------------------------------------------------------------------------

const LEVEL_WEIGHT: Record<string, number> = { MLB: 4, AAA: 3, AA: 2, A: 1 };

function statusChangeType(from: string, to: string): TransType {
  if (from === 'IL' && to === 'ACTIVE') return 'ACTIVATE_FROM_IL';
  if (from === 'ACTIVE' && to === 'IL') return 'PLACE_ON_IL';
  if (from === 'NA' && to === 'ACTIVE') return 'ACTIVATE_FROM_NA';
  if (from === 'ACTIVE' && to === 'NA') return 'PLACE_ON_NA';
  return 'ADD';
}

export async function approveTrade(
  actor: Actor,
  input: { tradeId: string; correspondingMoves?: Moves },
  now: Date = new Date(),
): Promise<{ status: string; executed: boolean }> {
  const { tradeId, correspondingMoves } = input;

  return prisma.$transaction(async (tx) => {
    await assertBeforeDeadline(tx, now, 'The FFBL trade deadline has passed. Pending trades can no longer be approved.');

    const trade = await tx.trade.findUnique({ where: { id: tradeId }, include: { approvals: true, assets: true } });
    if (!trade) throw notFound('Trade not found.');
    if (trade.status !== TradeStatus.PENDING) throw conflict(`Trade is already ${trade.status}.`);

    const approval = trade.approvals.find((a) => a.teamId === actor.teamId);
    if (!approval) throw forbidden('Your team is not part of this trade.');
    if (approval.status === ApprovalStatus.APPROVED) throw conflict('Your team has already approved this trade.');

    await tx.tradeApproval.update({
      where: { id: approval.id },
      data: {
        status: ApprovalStatus.APPROVED,
        decidedByUserId: actor.userId,
        decidedByName: await actorName(tx, actor.userId),
        respondedAt: now,
        correspondingMoves: movesJson(correspondingMoves),
      },
    });

    const touched = tradeLockIds(trade, [correspondingMoves]);
    const allApproved = trade.approvals.every((a) => a.id === approval.id || a.status === ApprovalStatus.APPROVED);
    if (!allApproved) {
      await recomputeLocks(tx, touched, now);
      return { status: 'Response recorded. Waiting on other managers.', executed: false };
    }

    // --- Execution: everyone has approved ---

    // A. Each team's corresponding moves (the final approver's come from this request).
    for (const a of trade.approvals) {
      const moves = a.id === approval.id ? readStoredMoves(correspondingMoves) : readStoredMoves(a.correspondingMoves);
      const teamId = a.teamId;

      for (const playerId of moves.drops) {
        await tx.player.update({ where: { id: playerId }, data: { teamId: null } });
        await tx.transaction.create({
          data: { type: 'DROP', playerId, teamId, details: 'Dropped as corresponding move for trade execution.' },
        });
      }

      for (const change of moves.levelChanges) {
        const player = await tx.player.findUnique({ where: { id: change.playerId }, select: { level: true } });
        if (!player?.level) continue;
        const type: TransType = (LEVEL_WEIGHT[change.newLevel] ?? 0) > (LEVEL_WEIGHT[player.level] ?? 0) ? 'PROMOTE' : 'DEMOTE';
        await tx.player.update({ where: { id: change.playerId }, data: { level: change.newLevel } });
        await tx.transaction.create({
          data: { type, playerId: change.playerId, teamId, details: `Moved from ${player.level} to ${change.newLevel} as a corresponding move for trade.` },
        });
      }

      for (const change of moves.statusChanges) {
        const player = await tx.player.findUnique({ where: { id: change.playerId }, select: { status: true } });
        if (!player) continue;
        await tx.player.update({ where: { id: change.playerId }, data: { status: change.newStatus } });
        await tx.transaction.create({
          data: {
            type: statusChangeType(player.status, change.newStatus),
            playerId: change.playerId,
            teamId,
            details: `Status changed from ${player.status} to ${change.newStatus} as a corresponding move for trade.`,
          },
        });
      }
    }

    // B. Traded players and picks change hands.
    for (const asset of trade.assets) {
      if (asset.playerId) {
        await tx.player.update({ where: { id: asset.playerId }, data: { teamId: asset.toTeamId } });
        await tx.transaction.create({
          data: {
            type: 'TRADE',
            playerId: asset.playerId,
            teamId: asset.toTeamId,
            tradeId: trade.id,
            details: `Traded from ${asset.fromTeamNameSnapshot} to ${asset.toTeamNameSnapshot}`,
          },
        });
      }
      if (asset.draftPickId) {
        await tx.draftPick.update({ where: { id: asset.draftPickId }, data: { currentOwnerId: asset.toTeamId } });
        await tx.transaction.create({
          data: {
            type: 'TRADE',
            draftPickId: asset.draftPickId,
            teamId: asset.toTeamId,
            tradeId: trade.id,
            details: `Acquired ${asset.pickNameSnapshot || 'Draft Pick'} via trade from ${asset.fromTeamNameSnapshot}.`,
          },
        });
      }
    }

    // C. Close the trade, then release its locks (other live trades may still hold some).
    await tx.trade.update({ where: { id: trade.id }, data: { status: TradeStatus.PROCESSED, closedAt: now } });
    await recomputeLocks(tx, touched, now);

    // D. Roster limits after the trade (the whole transaction rolls back if any team is over).
    const settings = await tx.leagueSettings.findUnique({ where: { id: 1 } });
    if (!settings) throw new Error('League settings not found.');
    if (settings.enforceRosterLimits) {
      for (const teamId of new Set(trade.assets.flatMap((a) => [a.fromTeamId, a.toTeamId]))) {
        const count = (where: Prisma.PlayerWhereInput) => tx.player.count({ where: { teamId, ...where } });
        const checks: [string, number, number][] = [
          ['MLB', await count({ level: 'MLB', status: 'ACTIVE' }), settings.mlbLimit],
          ['AAA', await count({ level: 'AAA', status: 'ACTIVE' }), settings.aaaLimit],
          ['AA', await count({ level: 'AA', status: 'ACTIVE' }), settings.aaLimit],
          ['A', await count({ level: 'A', status: 'ACTIVE' }), settings.aLimit],
          ['IL', await count({ status: 'IL' }), settings.ilLimit],
          ['NA', await count({ status: 'NA' }), settings.naLimit],
        ];
        for (const [label, n, limit] of checks) {
          if (n > limit) throw conflict(`Team ${teamId} exceeds the ${label} limit (${n}/${limit}).`);
        }
      }
    }

    return { status: 'Trade successfully processed!', executed: true };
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

  return prisma.$transaction(async (tx) => {
    const trade = await tx.trade.findUnique({ where: { id: tradeId }, include: { approvals: true, assets: true } });
    if (!trade) throw notFound('Trade not found.');
    if (trade.status !== TradeStatus.PENDING) throw conflict(`Trade is already ${trade.status}.`);

    const isProposer = trade.initiatingTeamId === actor.teamId;
    const approval = trade.approvals.find((a) => a.teamId === actor.teamId);
    if (!isProposer && !approval) throw forbidden('You are not part of this trade.');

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
