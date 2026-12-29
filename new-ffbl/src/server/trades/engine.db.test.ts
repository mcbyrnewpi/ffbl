import { beforeEach, describe, expect, it } from 'vitest';
import { loadLeagueState } from '@/server/season/load';
import { prisma } from '@/lib/prisma';
import { HttpError } from '@/server/http';
import { makeLeagueSettings, makeManager, makePick, makePlayer, makeProspect, makeTeam, makeSeason } from '@/server/test/factories';
import { approveTrade, declineTrade, proposeTrade, updateMoves, type Actor } from './engine';
import { expireStaleTrades } from './transaction';

// A small league: three teams, each with a primary manager, two players and a pick.
let A: Actor, B: Actor, C: Actor;
let pA: string, pA2: string, pB: string, pB2: string, pC: string, kA: string, kB: string;

beforeEach(async () => {
  await makeLeagueSettings();
  const actor = async (name: string) => {
    const team = await makeTeam({ name });
    const user = await makeManager(team.id, { name: `${name} GM` });
    return { userId: user.id, teamId: team.id };
  };
  A = await actor('Bridge Four');
  B = await actor('Bullet Club');
  C = await actor('Chinballs');
  const player = async (teamId: string, lastName: string) => (await makePlayer({ teamId, lastName })).id;
  pA = await player(A.teamId, 'Alpha');
  pA2 = await player(A.teamId, 'Alpha Two');
  pB = await player(B.teamId, 'Bravo');
  pB2 = await player(B.teamId, 'Bravo Two');
  pC = await player(C.teamId, 'Charlie');
  kA = (await makePick(A.teamId)).id;
  kB = (await makePick(B.teamId)).id;
});

const swap = (from: Actor, playerId: string, to: Actor) => ({ fromTeamId: from.teamId, toTeamId: to.teamId, playerId });
const pickTo = (from: Actor, draftPickId: string, to: Actor) => ({ fromTeamId: from.teamId, toTeamId: to.teamId, draftPickId });

async function lockedPlayers() {
  const rows = await prisma.player.findMany({ where: { isTradeLocked: true }, select: { lastName: true } });
  return rows.map((r) => r.lastName).sort();
}
async function lockedPicks() {
  return prisma.draftPick.count({ where: { isTradeLocked: true } });
}
async function rejects(promise: Promise<unknown>, status: number) {
  const err = await promise.then(() => null, (e) => e);
  expect(err).toBeInstanceOf(HttpError);
  expect((err as HttpError).status).toBe(status);
}

describe('proposeTrade', () => {
  it("records the proposer's approval and locks only the proposer's assets", async () => {
    const trade = await proposeTrade(A, { initiatingTeamId: A.teamId, assets: [swap(A, pA, B), swap(B, pB, A), pickTo(A, kA, B)] });

    expect(trade.status).toBe('PENDING');
    expect(trade.proposedByName).toBe('Bridge Four GM');
    const byTeam = Object.fromEntries(trade.approvals.map((a) => [a.teamId, a]));
    expect(byTeam[A.teamId]).toMatchObject({ status: 'APPROVED', decidedByUserId: A.userId, decidedByName: 'Bridge Four GM' });
    expect(byTeam[B.teamId]).toMatchObject({ status: 'PENDING', decidedByUserId: null });
    expect(await lockedPlayers()).toEqual(['Alpha']);
    expect(await lockedPicks()).toBe(1);
  });

  it("locks the proposer's corresponding-move players", async () => {
    await proposeTrade(A, {
      initiatingTeamId: A.teamId,
      assets: [swap(B, pB, A)],
      correspondingMoves: { drops: [pA2], levelChanges: [], statusChanges: [] },
    });
    expect(await lockedPlayers()).toEqual(['Alpha Two']);
  });

  it("keeps the proposer's note as the trade's first comment", async () => {
    const trade = await proposeTrade(A, { initiatingTeamId: A.teamId, assets: [swap(A, pA, B)], note: 'Alpha for Bravo, straight up?' });
    const comments = await prisma.tradeComment.findMany({ where: { tradeId: trade.id } });
    expect(comments).toEqual([expect.objectContaining({ userId: A.userId, content: 'Alpha for Bravo, straight up?' })]);

    const silent = await proposeTrade(A, { initiatingTeamId: A.teamId, assets: [pickTo(A, kA, B)], note: null });
    expect(await prisma.tradeComment.count({ where: { tradeId: silent.id } })).toBe(0);
  });

  it('stores no moves as a real null, not JSON null', async () => {
    const trade = await proposeTrade(A, { initiatingTeamId: A.teamId, assets: [swap(A, pA, B)] });
    const rows = await prisma.$queryRaw<{ n: bigint }[]>`
      SELECT count(*) AS n FROM "TradeApproval" WHERE "tradeId" = ${trade.id} AND "correspondingMoves" IS NULL`;
    expect(Number(rows[0].n)).toBe(2);
  });

  it('refuses a team with no primary manager', async () => {
    const orphan = await makeTeam({ name: 'Geckos' });
    const pG = (await makePlayer({ teamId: orphan.id })).id;
    await rejects(proposeTrade(A, { initiatingTeamId: A.teamId, assets: [swap(A, pA, { teamId: orphan.id, userId: '' }), { fromTeamId: orphan.id, toTeamId: A.teamId, playerId: pG }] }), 409);
    expect(await prisma.trade.count()).toBe(0);
  });

  it('refuses after the trade deadline', async () => {
    await makeLeagueSettings({ tradeDeadline: new Date(Date.now() - 1000) });
    await rejects(proposeTrade(A, { initiatingTeamId: A.teamId, assets: [swap(A, pA, B)] }), 403);
  });

  it("refuses after the active season's trade deadline (5b)", async () => {
    await makeSeason(2027, { tradeDeadline: new Date(Date.now() - 1000) });
    await makeLeagueSettings({ activeSeason: 2027 });
    await rejects(proposeTrade(A, { initiatingTeamId: A.teamId, assets: [swap(A, pA, B)] }), 403);
  });
});

describe('approveTrade', () => {
  it('executes when the last team approves, moving every asset and releasing every lock', async () => {
    const trade = await proposeTrade(A, { initiatingTeamId: A.teamId, assets: [swap(A, pA, B), swap(B, pB, A), pickTo(B, kB, A)] });

    const result = await approveTrade(B, { tradeId: trade.id });

    expect(result.executed).toBe(true);
    const after = await prisma.trade.findUniqueOrThrow({ where: { id: trade.id }, include: { approvals: true } });
    expect(after.status).toBe('PROCESSED');
    expect(after.closedAt).not.toBeNull();
    expect(after.approvals.find((a) => a.teamId === B.teamId)).toMatchObject({ status: 'APPROVED', decidedByName: 'Bullet Club GM' });
    expect((await prisma.player.findUniqueOrThrow({ where: { id: pA } })).teamId).toBe(B.teamId);
    expect((await prisma.player.findUniqueOrThrow({ where: { id: pB } })).teamId).toBe(A.teamId);
    expect((await prisma.draftPick.findUniqueOrThrow({ where: { id: kB } })).currentOwnerId).toBe(A.teamId);
    expect(await prisma.transaction.count({ where: { tradeId: trade.id, type: 'TRADE' } })).toBe(3);
    // Each entry names both teams and the manager who approved for the receiving team (DB1).
    const log = await prisma.transaction.findMany({ where: { tradeId: trade.id, type: 'TRADE' } });
    expect(log.find((t) => t.playerId === pA)).toMatchObject({ teamId: B.teamId, fromTeamId: A.teamId, toTeamId: B.teamId, actorUserId: B.userId });
    expect(log.find((t) => t.playerId === pB)).toMatchObject({ fromTeamId: B.teamId, toTeamId: A.teamId, actorUserId: A.userId });
    expect(log.find((t) => t.draftPickId === kB)).toMatchObject({ fromTeamId: B.teamId, toTeamId: A.teamId, actorUserId: A.userId });
    expect(await lockedPlayers()).toEqual([]);
    expect(await lockedPicks()).toBe(0);
  });

  it('applies every team\'s corresponding moves at execution and unlocks them', async () => {
    const prospect = (await makeProspect({ teamId: B.teamId })).id;
    const trade = await proposeTrade(A, {
      initiatingTeamId: A.teamId,
      assets: [swap(B, pB, A)],
      correspondingMoves: { drops: [pA2], levelChanges: [], statusChanges: [] },
    });
    await approveTrade(B, { tradeId: trade.id, correspondingMoves: { drops: [], levelChanges: [{ playerId: prospect, newLevel: 'AAA' }], statusChanges: [] } });

    const dropped = await prisma.player.findUniqueOrThrow({ where: { id: pA2 } });
    const moved = await prisma.player.findUniqueOrThrow({ where: { id: prospect } });
    expect(dropped.teamId).toBeNull();
    expect(moved.level).toBe('AAA');
    expect(await lockedPlayers()).toEqual([]);
  });

  it('in a 3-team trade, a partial approval locks the approver\'s assets and moves (T2)', async () => {
    const trade = await proposeTrade(A, { initiatingTeamId: A.teamId, assets: [swap(A, pA, B), swap(B, pB, C), swap(C, pC, A)] });

    const result = await approveTrade(B, { tradeId: trade.id, correspondingMoves: { drops: [pB2], levelChanges: [], statusChanges: [] } });

    expect(result.executed).toBe(false);
    expect(await lockedPlayers()).toEqual(['Alpha', 'Bravo', 'Bravo Two']);
  });

  it('refuses a closed trade, an outsider, and a second approval', async () => {
    const trade = await proposeTrade(A, { initiatingTeamId: A.teamId, assets: [swap(A, pA, B), swap(B, pB, C), swap(C, pC, A)] });
    const outsider = await makeTeam({ name: 'Geckos' });
    const outsiderGm = await makeManager(outsider.id);

    await rejects(approveTrade({ userId: outsiderGm.id, teamId: outsider.id }, { tradeId: trade.id }), 403);
    await rejects(approveTrade(A, { tradeId: trade.id }), 409);
    await declineTrade(C, { tradeId: trade.id });
    await rejects(approveTrade(B, { tradeId: trade.id }), 409);
    await rejects(approveTrade(B, { tradeId: 'no-such-trade' }), 404);
  });
});

describe('declineTrade', () => {
  it('a receiving team declines: DECLINED, its approval REJECTED, and every lock released, including moves (T1)', async () => {
    const trade = await proposeTrade(A, {
      initiatingTeamId: A.teamId,
      assets: [swap(A, pA, B), swap(B, pB, A)],
      correspondingMoves: { drops: [pA2], levelChanges: [], statusChanges: [] },
    });
    expect(await lockedPlayers()).toEqual(['Alpha', 'Alpha Two']);

    const result = await declineTrade(B, { tradeId: trade.id });

    expect(result.withdrawn).toBe(false);
    const after = await prisma.trade.findUniqueOrThrow({ where: { id: trade.id }, include: { approvals: true } });
    expect(after).toMatchObject({ status: 'CANCELLED', cancelReason: 'DECLINED', cancelledByTeamId: B.teamId });
    expect(after.approvals.find((a) => a.teamId === B.teamId)).toMatchObject({ status: 'REJECTED', decidedByName: 'Bullet Club GM' });
    expect(await lockedPlayers()).toEqual([]);
  });

  it('the proposer withdraws: WITHDRAWN, locks released', async () => {
    const trade = await proposeTrade(A, { initiatingTeamId: A.teamId, assets: [swap(A, pA, B), pickTo(A, kA, B)] });

    const result = await declineTrade(A, { tradeId: trade.id });

    expect(result.withdrawn).toBe(true);
    expect(await prisma.trade.findUniqueOrThrow({ where: { id: trade.id } })).toMatchObject({ status: 'CANCELLED', cancelReason: 'WITHDRAWN', cancelledByTeamId: A.teamId });
    expect(await lockedPlayers()).toEqual([]);
    expect(await lockedPicks()).toBe(0);
  });

  it('leaves the locks of other live trades alone', async () => {
    await proposeTrade(A, { initiatingTeamId: A.teamId, assets: [swap(A, pA, B)] });
    const other = await proposeTrade(C, { initiatingTeamId: C.teamId, assets: [swap(A, pA2, C), swap(C, pC, A)] });

    await declineTrade(A, { tradeId: other.id });

    expect(await lockedPlayers()).toEqual(['Alpha']);
  });

  it('refuses an outsider and a closed trade', async () => {
    const trade = await proposeTrade(A, { initiatingTeamId: A.teamId, assets: [swap(A, pA, B)] });
    await rejects(declineTrade(C, { tradeId: trade.id }), 403);
    await declineTrade(B, { tradeId: trade.id });
    await rejects(declineTrade(A, { tradeId: trade.id }), 409);
  });
});

describe('counter offers', () => {
  it('closes the original as COUNTERED, records the response, links the counter, and moves the locks (T4)', async () => {
    const original = await proposeTrade(A, { initiatingTeamId: A.teamId, assets: [swap(A, pA, B), swap(B, pB, A)] });
    expect(await lockedPlayers()).toEqual(['Alpha']);

    const counter = await proposeTrade(B, {
      initiatingTeamId: B.teamId,
      assets: [swap(A, pA, B), swap(A, pA2, B), swap(B, pB, A)],
      counteringTradeId: original.id,
    });

    const closed = await prisma.trade.findUniqueOrThrow({ where: { id: original.id }, include: { approvals: true } });
    expect(closed).toMatchObject({ status: 'CANCELLED', cancelReason: 'COUNTERED', cancelledByTeamId: B.teamId });
    expect(closed.approvals.find((a) => a.teamId === B.teamId)).toMatchObject({ status: 'REJECTED', decidedByName: 'Bullet Club GM' });
    expect(counter.counteredFromTradeId).toBe(original.id);
    // Alpha was locked by A's original offer; A hasn't approved the counter, so only B's player is locked now.
    expect(await lockedPlayers()).toEqual(['Bravo']);
  });

  it('refuses to counter a trade the team is not in, or one already closed', async () => {
    const original = await proposeTrade(A, { initiatingTeamId: A.teamId, assets: [swap(A, pA, B)] });
    await rejects(proposeTrade(C, { initiatingTeamId: C.teamId, assets: [swap(C, pC, A)], counteringTradeId: original.id }), 403);
    await declineTrade(B, { tradeId: original.id });
    await rejects(proposeTrade(B, { initiatingTeamId: B.teamId, assets: [swap(B, pB, A)], counteringTradeId: original.id }), 409);
  });
});

// The rules themselves are covered in moves.test.ts; these check the engine applies them.
describe('corresponding move rules (S2)', () => {
  const none = { drops: [], levelChanges: [], statusChanges: [] };

  it("refuses a rival's player at propose and at approve, and records nothing", async () => {
    const assets = [swap(A, pA, B), swap(B, pB, A)];
    await rejects(proposeTrade(A, { initiatingTeamId: A.teamId, assets, correspondingMoves: { ...none, drops: [pC] } }), 400);
    expect(await prisma.trade.count()).toBe(0);

    const trade = await proposeTrade(A, { initiatingTeamId: A.teamId, assets });
    await rejects(approveTrade(B, { tradeId: trade.id, correspondingMoves: { ...none, drops: [pC] } }), 400);
    const approval = await prisma.tradeApproval.findFirstOrThrow({ where: { tradeId: trade.id, teamId: B.teamId } });
    expect(approval.status).toBe('PENDING');
    expect((await prisma.player.findUniqueOrThrow({ where: { id: pC } })).teamId).toBe(C.teamId);
  });

  it('refuses a bad move on a partial approval, not only on the final one', async () => {
    const trade = await proposeTrade(A, { initiatingTeamId: A.teamId, assets: [swap(A, pA, B), swap(B, pB, C), swap(C, pC, A)] });
    await rejects(approveTrade(B, { tradeId: trade.id, correspondingMoves: { ...none, drops: [pA2] } }), 400);
  });

  it('refuses a move on an outgoing or an incoming player', async () => {
    const assets = [swap(A, pA, B), swap(B, pB, A)];
    await rejects(proposeTrade(A, { initiatingTeamId: A.teamId, assets, correspondingMoves: { ...none, drops: [pA] } }), 400);
    await rejects(proposeTrade(A, { initiatingTeamId: A.teamId, assets, correspondingMoves: { ...none, drops: [pB] } }), 400);
  });

  it('re-checks moves stored on a pending offer at execution, and holds the trade if one is bad', async () => {
    const trade = await proposeTrade(A, { initiatingTeamId: A.teamId, assets: [swap(A, pA, B), swap(B, pB, A)] });
    // As an offer made before these rules existed could look.
    await prisma.tradeApproval.updateMany({ where: { tradeId: trade.id, teamId: A.teamId }, data: { correspondingMoves: { ...none, drops: [pC] } } });

    const result = await approveTrade(B, { tradeId: trade.id });

    expect(result.executed).toBe(false);
    expect(result.alerted).toEqual([expect.objectContaining({ teamName: 'Bridge Four', problem: expect.stringMatching(/not on the roster/) })]);
    expect((await prisma.trade.findUniqueOrThrow({ where: { id: trade.id } })).status).toBe('PENDING');
    expect((await prisma.player.findUniqueOrThrow({ where: { id: pC } })).teamId).toBe(C.teamId);
    expect((await prisma.player.findUniqueOrThrow({ where: { id: pA } })).teamId).toBe(A.teamId);
  });

  it('sets the 60-day IL unlock date at execution, and logs the right transaction types', async () => {
    const back = (await makePlayer({ teamId: B.teamId, status: 'IL_60', il60UnlockDate: new Date(Date.now() - 1000) })).id;
    const trade = await proposeTrade(A, {
      initiatingTeamId: A.teamId,
      assets: [swap(A, pA, B)],
      correspondingMoves: { ...none, statusChanges: [{ playerId: pA2, newStatus: 'IL_60' }] },
    });
    const now = new Date();
    await approveTrade(B, { tradeId: trade.id, correspondingMoves: { ...none, statusChanges: [{ playerId: back, newStatus: 'ACTIVE' }] } }, now);

    const placed = await prisma.player.findUniqueOrThrow({ where: { id: pA2 } });
    expect(placed.status).toBe('IL_60');
    expect(placed.il60UnlockDate?.getTime()).toBe(now.getTime() + 60 * 24 * 60 * 60 * 1000);
    expect(await prisma.player.findUniqueOrThrow({ where: { id: back } })).toMatchObject({ status: 'ACTIVE', il60UnlockDate: null });
    const types = await prisma.transaction.findMany({ where: { playerId: { in: [pA2, back] } }, select: { type: true } });
    expect(types.map((t) => t.type).sort()).toEqual(['ACTIVATE_FROM_IL_60', 'PLACE_ON_IL_60']);
    expect(await prisma.transaction.findFirstOrThrow({ where: { playerId: back } })).toMatchObject({
      tradeId: trade.id,
      actorUserId: B.userId,
      fromStatus: 'IL_60',
      toStatus: 'ACTIVE',
    });
  });

  it('dropping a player from the 60-day IL clears his unlock date', async () => {
    const hurt = (await makePlayer({ teamId: A.teamId, status: 'IL_60', il60UnlockDate: new Date(Date.now() + 1_000_000) })).id;
    const trade = await proposeTrade(A, { initiatingTeamId: A.teamId, assets: [swap(A, pA, B)], correspondingMoves: { ...none, drops: [hurt] } });
    await approveTrade(B, { tradeId: trade.id });
    expect(await prisma.player.findUniqueOrThrow({ where: { id: hurt } })).toMatchObject({ teamId: null, il60UnlockDate: null });
  });
});

const none = { drops: [], levelChanges: [], statusChanges: [] };
const tradeRow = (id: string) => prisma.trade.findUniqueOrThrow({ where: { id } });
async function message(promise: Promise<unknown>) {
  return promise.then(() => null, (e) => (e as Error).message);
}

describe('proposing only what a team really has', () => {
  it('refuses a player or pick listed under a team that does not own it, on either side', async () => {
    await rejects(proposeTrade(A, { initiatingTeamId: A.teamId, assets: [swap(A, pC, B)] }), 409);
    await rejects(proposeTrade(A, { initiatingTeamId: A.teamId, assets: [swap(A, pA, B), swap(B, pC, A)] }), 409);
    await rejects(proposeTrade(A, { initiatingTeamId: A.teamId, assets: [pickTo(A, kB, B)] }), 409);
    await rejects(proposeTrade(A, { initiatingTeamId: A.teamId, assets: [swap(A, 'no-such-player', B)] }), 400);
    expect(await prisma.trade.count()).toBe(0);
  });

  it("a false claim on a rival's player can't cancel other teams' offers", async () => {
    const real = await proposeTrade(B, { initiatingTeamId: B.teamId, assets: [swap(B, pB, C), swap(C, pC, B)] });
    await rejects(proposeTrade(A, { initiatingTeamId: A.teamId, assets: [swap(A, pC, B)] }), 409);
    expect((await tradeRow(real.id)).status).toBe('PENDING');
  });

  it('refuses a pick that has already been used', async () => {
    const used = await makePick(A.teamId, { round: 2, playerId: pA2 });
    await rejects(proposeTrade(A, { initiatingTeamId: A.teamId, assets: [pickTo(A, used.id, B)] }), 409);
  });

  it('refuses the same asset listed twice', async () => {
    await rejects(proposeTrade(A, { initiatingTeamId: A.teamId, assets: [swap(A, pA, B), swap(A, pA, C)] }), 400);
  });

  it('refuses an approval when the approver no longer owns its side', async () => {
    const trade = await proposeTrade(A, { initiatingTeamId: A.teamId, assets: [swap(A, pA, B), swap(B, pB, A)] });
    await prisma.player.update({ where: { id: pB }, data: { teamId: null } });
    await rejects(approveTrade(B, { tradeId: trade.id }), 409);
    expect((await prisma.player.findUniqueOrThrow({ where: { id: pA } })).teamId).toBe(A.teamId);
  });
});

describe('pick names', () => {
  it("stores each pick by its original team's name, which doesn't change as it's traded", async () => {
    const trade = await proposeTrade(A, { initiatingTeamId: A.teamId, assets: [pickTo(A, kA, B), pickTo(B, kB, A)] });
    const names = await prisma.tradeAsset.findMany({ where: { tradeId: trade.id }, select: { pickNameSnapshot: true } });
    expect(names.map((n) => n.pickNameSnapshot).sort()).toEqual(["Bridge Four's 2027 1st", "Bullet Club's 2027 1st"]);
  });

  it('stores the position as it stood: saved, or estimated from the standings', async () => {
    const league = await loadLeagueState();
    expect(league.draftYear).toBe(2027);
    await prisma.draftPick.update({ where: { id: kA }, data: { pickNumber: 3 } });
    await makeSeason(league.standingsYear);
    for (const [t, regularSeasonRank] of [[A, 1], [B, 2], [C, 3]] as const) {
      await prisma.seasonStanding.create({ data: { year: league.standingsYear, teamId: t.teamId, teamName: 'x', regularSeasonRank, wins: 0, losses: 0 } });
    }
    const trade = await proposeTrade(A, { initiatingTeamId: A.teamId, assets: [pickTo(A, kA, B), pickTo(B, kB, A)] });
    const names = await prisma.tradeAsset.findMany({ where: { tradeId: trade.id }, select: { pickNameSnapshot: true } });
    expect(names.map((n) => n.pickNameSnapshot).sort()).toEqual(["Bridge Four's 2027 1st · pick #3", "Bullet Club's 2027 1st · est. pick #2"]);
  });

  it('names a pick the same way when refusing it', async () => {
    await proposeTrade(A, { initiatingTeamId: A.teamId, assets: [pickTo(A, kA, B)] });
    expect(await message(proposeTrade(C, { initiatingTeamId: C.teamId, assets: [pickTo(A, kA, C)] }))).toMatch(
      /^Bridge Four's 2027 1st is in a proposed trade/,
    );
  });
});

describe('one live commitment per asset (T7)', () => {
  it('refuses a second outgoing offer with the same player or pick', async () => {
    await proposeTrade(A, { initiatingTeamId: A.teamId, assets: [swap(A, pA, B), pickTo(A, kA, B)] });
    const again = proposeTrade(A, { initiatingTeamId: A.teamId, assets: [swap(A, pA, C)] });
    expect(await message(again)).toMatch(/Player Alpha is already in one of your proposed trades/);
    await rejects(proposeTrade(A, { initiatingTeamId: A.teamId, assets: [pickTo(A, kA, C)] }), 409);
    expect(await prisma.trade.count()).toBe(1);
  });

  it("refuses a rival's offer for a committed player, without saying whose trade he is in", async () => {
    await proposeTrade(A, { initiatingTeamId: A.teamId, assets: [swap(A, pA, B)] });
    const text = await message(proposeTrade(C, { initiatingTeamId: C.teamId, assets: [swap(A, pA, C), swap(C, pC, A)] }));
    expect(text).toMatch(/Player Alpha is in a proposed trade/);
    expect(text).not.toContain('Bullet Club');
  });

  it('counts corresponding-move players as committed, both ways', async () => {
    await proposeTrade(A, { initiatingTeamId: A.teamId, assets: [swap(B, pB, A)], correspondingMoves: { ...none, drops: [pA2] } });
    await rejects(proposeTrade(C, { initiatingTeamId: C.teamId, assets: [swap(A, pA2, C)] }), 409);
    await rejects(proposeTrade(A, { initiatingTeamId: A.teamId, assets: [swap(A, pA, C)], correspondingMoves: { ...none, drops: [pA2] } }), 409);
  });

  it('frees the player once the offer is withdrawn or has expired', async () => {
    const first = await proposeTrade(A, { initiatingTeamId: A.teamId, assets: [swap(A, pA, B)] });
    await declineTrade(A, { tradeId: first.id });
    const past = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);
    await proposeTrade(A, { initiatingTeamId: A.teamId, assets: [swap(A, pA, B)], expiresInDays: 1 }, past);
    const third = await proposeTrade(A, { initiatingTeamId: A.teamId, assets: [swap(A, pA, C)] });
    expect(third.status).toBe('PENDING');
  });
});

describe('cancelling offers whose asset was committed elsewhere (ASSET_UNAVAILABLE)', () => {
  it("proposing cancels older rival offers for the same player and releases the rival's locks", async () => {
    const rival = await proposeTrade(C, { initiatingTeamId: C.teamId, assets: [swap(A, pA, C), swap(C, pC, A)] });
    const unrelated = await proposeTrade(B, { initiatingTeamId: B.teamId, assets: [swap(B, pB2, A), swap(A, pA2, B)] });

    const mine = await proposeTrade(A, { initiatingTeamId: A.teamId, assets: [swap(A, pA, B), swap(B, pB, A)] });

    const closed = await tradeRow(rival.id);
    expect(closed).toMatchObject({ status: 'CANCELLED', cancelReason: 'ASSET_UNAVAILABLE', cancelledByTeamId: A.teamId });
    expect(closed.closedAt).not.toBeNull();
    expect((await tradeRow(mine.id)).status).toBe('PENDING');
    expect((await tradeRow(unrelated.id)).status).toBe('PENDING');
    expect(await lockedPlayers()).toEqual(['Alpha', 'Bravo Two']);
  });

  it('cancels rival offers for a committed pick and for a corresponding-move player', async () => {
    const forPick = await proposeTrade(C, { initiatingTeamId: C.teamId, assets: [pickTo(A, kA, C)] });
    const forDrop = await proposeTrade(B, { initiatingTeamId: B.teamId, assets: [swap(A, pA2, B)] });

    await proposeTrade(A, { initiatingTeamId: A.teamId, assets: [pickTo(A, kA, B)], correspondingMoves: { ...none, drops: [pA2] } });

    expect((await tradeRow(forPick.id)).cancelReason).toBe('ASSET_UNAVAILABLE');
    expect((await tradeRow(forDrop.id)).cancelReason).toBe('ASSET_UNAVAILABLE');
  });

  it('a partial approval in a 3-team trade commits the approver, and spares the trade itself', async () => {
    const rival = await proposeTrade(C, { initiatingTeamId: C.teamId, assets: [swap(B, pB, C)] });
    const threeWay = await proposeTrade(A, { initiatingTeamId: A.teamId, assets: [swap(A, pA, B), swap(B, pB, C), swap(C, pC, A)] });
    expect((await tradeRow(rival.id)).status).toBe('PENDING'); // B hasn't committed Bravo yet

    await approveTrade(B, { tradeId: threeWay.id });

    expect((await tradeRow(rival.id)).cancelReason).toBe('ASSET_UNAVAILABLE');
    expect((await tradeRow(threeWay.id)).status).toBe('PENDING');
  });

  it('refuses to approve with a player the approver has promised elsewhere', async () => {
    const trade = await proposeTrade(A, { initiatingTeamId: A.teamId, assets: [swap(A, pA, B), swap(B, pB, A)] });
    await proposeTrade(B, { initiatingTeamId: B.teamId, assets: [swap(B, pB2, C)] });
    await rejects(approveTrade(B, { tradeId: trade.id, correspondingMoves: { ...none, drops: [pB2] } }), 409);
  });
});

describe('expired offers', () => {
  it("can't be approved, even before they are marked EXPIRED", async () => {
    const past = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);
    const trade = await proposeTrade(A, { initiatingTeamId: A.teamId, assets: [swap(A, pA, B)], expiresInDays: 1 }, past);
    await rejects(approveTrade(B, { tradeId: trade.id }), 409);
    expect((await prisma.player.findUniqueOrThrow({ where: { id: pA } })).teamId).toBe(A.teamId);
  });
});

const outcomes = async (promises: Promise<unknown>[]) => {
  const results = await Promise.allSettled(promises);
  for (const r of results) if (r.status === 'rejected') expect(r.reason).toBeInstanceOf(HttpError);
  return results.map((r) => r.status).sort();
};

describe('simultaneous actions (T5)', () => {
  it('a double-submitted final approval executes once', async () => {
    const trade = await proposeTrade(A, { initiatingTeamId: A.teamId, assets: [swap(A, pA, B), swap(B, pB, A)] });
    const results = await outcomes([1, 2, 3].map(() => approveTrade(B, { tradeId: trade.id })));
    expect(results).toEqual(['fulfilled', 'rejected', 'rejected']);
    expect(await prisma.transaction.count({ where: { tradeId: trade.id } })).toBe(2);
  });

  it('the last two approvals of a 3-team trade arriving together still execute it', async () => {
    const trade = await proposeTrade(A, { initiatingTeamId: A.teamId, assets: [swap(A, pA, B), swap(B, pB, C), swap(C, pC, A)] });
    await outcomes([approveTrade(B, { tradeId: trade.id }), approveTrade(C, { tradeId: trade.id })]);
    expect((await tradeRow(trade.id)).status).toBe('PROCESSED');
    expect(await prisma.transaction.count({ where: { tradeId: trade.id } })).toBe(3);
  });

  it('two offers for the same player sent together leave only one', async () => {
    const results = await outcomes([
      proposeTrade(A, { initiatingTeamId: A.teamId, assets: [swap(A, pA, B)] }),
      proposeTrade(A, { initiatingTeamId: A.teamId, assets: [swap(A, pA, C)] }),
    ]);
    expect(results).toEqual(['fulfilled', 'rejected']);
    expect(await prisma.trade.count({ where: { status: 'PENDING' } })).toBe(1);
  });

  it('approving and withdrawing together: one wins, and the rosters match it', async () => {
    const trade = await proposeTrade(A, { initiatingTeamId: A.teamId, assets: [swap(A, pA, B)] });
    const results = await outcomes([approveTrade(B, { tradeId: trade.id }), declineTrade(A, { tradeId: trade.id })]);
    expect(results).toEqual(['fulfilled', 'rejected']);
    const { status } = await tradeRow(trade.id);
    const { teamId } = await prisma.player.findUniqueOrThrow({ where: { id: pA } });
    expect(teamId).toBe(status === 'PROCESSED' ? B.teamId : A.teamId);
  });
});

describe('execution checks', () => {
  it("refuses when another team's asset has gone since they approved (T6)", async () => {
    const trade = await proposeTrade(A, { initiatingTeamId: A.teamId, assets: [swap(A, pA, B), swap(B, pB, A)] });
    await prisma.player.update({ where: { id: pA }, data: { teamId: null } });
    expect(await message(approveTrade(B, { tradeId: trade.id }))).toMatch(/Player Alpha is not on the team trading him away/);
    expect((await prisma.player.findUniqueOrThrow({ where: { id: pB } })).teamId).toBe(B.teamId);
  });

  it('refuses when a traded pick has been used since', async () => {
    const trade = await proposeTrade(A, { initiatingTeamId: A.teamId, assets: [pickTo(A, kA, B)] });
    await prisma.draftPick.update({ where: { id: kA }, data: { playerId: pA2 } });
    await rejects(approveTrade(B, { tradeId: trade.id }), 409);
  });

  it('holds a trade that would leave another team over a limit, naming the team, and moves nothing (R2)', async () => {
    await makeLeagueSettings({ mlbLimit: 3 });
    const trade = await proposeTrade(A, { initiatingTeamId: A.teamId, assets: [swap(B, pB, A)] });
    // Bridge Four fills its last MLB spot after proposing.
    await makePlayer({ teamId: A.teamId });
    const result = await approveTrade(B, { tradeId: trade.id });
    expect(result.status).toBe('Approved. Waiting on Bridge Four to adjust its roster.');
    expect(result.alerted?.[0].problem).toMatch(/MLB is over its limit \(4\/3\)/);
    expect((await tradeRow(trade.id)).status).toBe('PENDING');
    expect((await prisma.player.findUniqueOrThrow({ where: { id: pB } })).teamId).toBe(B.teamId);
  });

  it('counts the 60-day IL limit when the league has one (R2)', async () => {
    const hurt = (await makePlayer({ teamId: A.teamId, status: 'IL_60' })).id;
    await makePlayer({ teamId: B.teamId, status: 'IL_60' });
    await makeLeagueSettings({ il60Limit: 1 });
    const trade = await proposeTrade(A, { initiatingTeamId: A.teamId, assets: [swap(A, hurt, B)] });
    expect(await message(approveTrade(B, { tradeId: trade.id }))).toMatch(/60-day IL is over its limit \(2\/1\)/);
    await makeLeagueSettings({ il60Limit: null });
    expect((await approveTrade(B, { tradeId: trade.id })).executed).toBe(true);
  });

  it('refreshes the name snapshots, so history shows the names on the day it happened', async () => {
    const trade = await proposeTrade(A, { initiatingTeamId: A.teamId, assets: [swap(A, pA, B)] });
    await prisma.team.update({ where: { id: B.teamId }, data: { name: 'New Name' } });
    await prisma.player.update({ where: { id: pA }, data: { lastName: 'Renamed' } });
    await approveTrade(B, { tradeId: trade.id });
    const asset = await prisma.tradeAsset.findFirstOrThrow({ where: { tradeId: trade.id } });
    expect(asset).toMatchObject({ toTeamNameSnapshot: 'New Name', playerNameSnapshot: 'Player Renamed' });
    const log = await prisma.transaction.findFirstOrThrow({ where: { tradeId: trade.id } });
    expect(log.details).toBe('Traded from Bridge Four to New Name');
  });
});

describe('expiry (T6)', () => {
  const past = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);
  const expired = () =>
    proposeTrade(A, { initiatingTeamId: A.teamId, assets: [swap(A, pA, B), pickTo(A, kA, B)], expiresInDays: 1 }, past);

  it('marks overdue offers EXPIRED and releases their locks, leaving live ones', async () => {
    const old = await expired();
    const live = await proposeTrade(B, { initiatingTeamId: B.teamId, assets: [swap(B, pB, C)] }, past);
    expect(await lockedPlayers()).toEqual(['Alpha', 'Bravo']);

    expect(await expireStaleTrades()).toBe(1);

    const row = await tradeRow(old.id);
    expect(row.status).toBe('EXPIRED');
    expect(row.closedAt).not.toBeNull();
    expect((await tradeRow(live.id)).status).toBe('PENDING');
    expect(await lockedPlayers()).toEqual(['Bravo']);
    expect(await lockedPicks()).toBe(0);
    expect(await expireStaleTrades()).toBe(0);
  });

  it('is safe to run several times at once', async () => {
    await expired();
    const counts = await Promise.all([expireStaleTrades(), expireStaleTrades(), expireStaleTrades()]);
    expect(counts.reduce((a, b) => a + b)).toBe(1);
  });

  it('any trade action also clears overdue offers', async () => {
    const old = await expired();
    await proposeTrade(C, { initiatingTeamId: C.teamId, assets: [swap(C, pC, B)] });
    expect((await tradeRow(old.id)).status).toBe('EXPIRED');
  });

  it('an expired offer can no longer be approved, countered or declined', async () => {
    const { id } = await expired();
    const counter = { initiatingTeamId: B.teamId, assets: [swap(B, pB, A)], counteringTradeId: id };
    for (const attempt of [approveTrade(B, { tradeId: id }), proposeTrade(B, counter), declineTrade(B, { tradeId: id })]) {
      expect(await message(attempt)).toBe('This offer has expired.');
    }
    expect((await tradeRow(id)).cancelReason).toBeNull();
  });
});

describe('incoming players and placements (4e)', () => {
  const NO_MOVES = { drops: [], levelChanges: [], statusChanges: [] };
  /** Career numbers that rule a player out of every minor league level. */
  const veteranData = {
    currentTeam: { id: 147, name: 'New York Yankees' },
    stats: [{ type: { displayName: 'career' }, group: { displayName: 'hitting' }, splits: [{ stat: { atBats: 5000, gamesPlayed: 1400 } }] }],
  };
  const levelOf = async (id: string) => (await prisma.player.findUniqueOrThrow({ where: { id } })).level;
  /** Sorted: rows written in one transaction share a timestamp, so their order is unknown. */
  const types = async (playerId: string) => (await prisma.transaction.findMany({ where: { playerId } })).map((t) => t.type).sort();

  it('places an incoming player at the chosen level, logged as PLACE, never a promotion or demotion', async () => {
    const prospect = (await makeProspect({ teamId: B.teamId, level: 'AAA' })).id;
    const trade = await proposeTrade(A, {
      initiatingTeamId: A.teamId,
      assets: [swap(B, prospect, A)],
      correspondingMoves: { ...NO_MOVES, placements: [{ playerId: prospect, level: 'AA' }] },
    });

    expect(await lockedPlayers()).toEqual([]);
    expect((await approveTrade(B, { tradeId: trade.id })).executed).toBe(true);

    expect(await levelOf(prospect)).toBe('AA');
    expect(await types(prospect)).toEqual(['PLACE', 'TRADE']);
  });

  it('logs nothing extra when the placement keeps his level', async () => {
    const prospect = (await makeProspect({ teamId: B.teamId, level: 'AAA' })).id;
    const trade = await proposeTrade(A, {
      initiatingTeamId: A.teamId,
      assets: [swap(B, prospect, A)],
      correspondingMoves: { ...NO_MOVES, placements: [{ playerId: prospect, level: 'AAA' }] },
    });
    await approveTrade(B, { tradeId: trade.id });
    expect(await types(prospect)).toEqual(['TRADE']);
  });

  it("the receiving team places its incoming players when it approves", async () => {
    const prospect = (await makeProspect({ teamId: A.teamId, level: 'AAA' })).id;
    const trade = await proposeTrade(A, { initiatingTeamId: A.teamId, assets: [swap(A, prospect, B)] });
    await approveTrade(B, { tradeId: trade.id, correspondingMoves: { ...NO_MOVES, placements: [{ playerId: prospect, level: 'A' }] } });
    expect(await levelOf(prospect)).toBe('A');
  });

  it('refuses an incoming player who can no longer stay at his level and has no placement', async () => {
    const vet = (await makeProspect({ teamId: A.teamId, level: 'AAA', mlbRawData: veteranData })).id;
    const trade = await proposeTrade(A, { initiatingTeamId: A.teamId, assets: [swap(A, vet, B)] });

    expect(await message(approveTrade(B, { tradeId: trade.id }))).toMatch(/can't stay at AAA: .* Choose another level for him/);
    expect((await approveTrade(B, { tradeId: trade.id, correspondingMoves: { ...NO_MOVES, placements: [{ playerId: vet, level: 'MLB' }] } })).executed).toBe(true);
    expect(await levelOf(vet)).toBe('MLB');
  });

  it('re-checks a placement at execution, and holds the trade if it is no longer legal', async () => {
    const prospect = (await makeProspect({ teamId: B.teamId, level: 'AAA' })).id;
    const trade = await proposeTrade(A, {
      initiatingTeamId: A.teamId,
      assets: [swap(B, prospect, A)],
      correspondingMoves: { ...NO_MOVES, placements: [{ playerId: prospect, level: 'AA' }] },
    });
    await prisma.player.update({ where: { id: prospect }, data: { mlbRawData: veteranData } });

    const result = await approveTrade(B, { tradeId: trade.id });
    expect(result.alerted?.map((t) => t.problem)).toEqual([expect.stringMatching(/can't be placed at AA/)]);
    expect((await prisma.player.findUniqueOrThrow({ where: { id: prospect } })).teamId).toBe(B.teamId);
  });

  it('activates an NA player with no level at the chosen level, logging the placement and the activation', async () => {
    const stash = (await makeProspect({ teamId: B.teamId, level: null, status: 'NA' })).id;
    const trade = await proposeTrade(A, { initiatingTeamId: A.teamId, assets: [swap(A, pA, B)] });
    await approveTrade(B, {
      tradeId: trade.id,
      correspondingMoves: { ...NO_MOVES, levelChanges: [{ playerId: stash, newLevel: 'AAA' }], statusChanges: [{ playerId: stash, newStatus: 'ACTIVE' }] },
    });
    expect(await prisma.player.findUniqueOrThrow({ where: { id: stash } })).toMatchObject({ level: 'AAA', status: 'ACTIVE' });
    expect(await types(stash)).toEqual(['ACTIVATE_FROM_NA', 'PLACE']);
  });
});

describe('roster limits at propose and approve (4e)', () => {
  const NO_MOVES = { drops: [], levelChanges: [], statusChanges: [] };
  let incoming: string[];

  beforeEach(async () => {
    await makeLeagueSettings({ aaaLimit: 2 });
    await makeProspect({ teamId: A.teamId, level: 'AAA' });
    incoming = [(await makeProspect({ teamId: B.teamId, level: 'AAA' })).id, (await makeProspect({ teamId: B.teamId, level: 'AAA' })).id];
  });
  const assets = () => incoming.map((id) => swap(B, id, A));

  it('refuses a proposal that would put the proposer over a limit, counting placements', async () => {
    expect(await message(proposeTrade(A, { initiatingTeamId: A.teamId, assets: assets() }))).toBe(
      'After this trade your roster would be over a limit: AAA is over its limit (3/2). Add corresponding moves to make room.',
    );
    const placed = { ...NO_MOVES, placements: [{ playerId: incoming[1], level: 'AA' as const }] };
    expect((await proposeTrade(A, { initiatingTeamId: A.teamId, assets: assets(), correspondingMoves: placed })).status).toBe('PENDING');
  });

  it('refuses an approval that would put the approver over a limit, and records nothing', async () => {
    const trade = await proposeTrade(B, { initiatingTeamId: B.teamId, assets: [swap(B, pB, A)] });
    await makePlayer({ teamId: A.teamId, level: 'MLB' });
    await makeLeagueSettings({ aaaLimit: 2, mlbLimit: 3 });
    expect(await message(approveTrade(A, { tradeId: trade.id }))).toMatch(/your roster would be over a limit: MLB is over its limit \(4\/3\)/);
    expect((await prisma.tradeApproval.findFirstOrThrow({ where: { tradeId: trade.id, teamId: A.teamId } })).status).toBe('PENDING');
    expect((await approveTrade(A, { tradeId: trade.id, correspondingMoves: { ...NO_MOVES, drops: [pA2] } })).executed).toBe(true);
  });

  it('does not check limits when the league has them switched off', async () => {
    await makeLeagueSettings({ enforceRosterLimits: false });
    expect((await proposeTrade(A, { initiatingTeamId: A.teamId, assets: assets() })).status).toBe('PENDING');
  });
});

describe('trades held for a team to adjust its roster (4e)', () => {
  const HOUR = 60 * 60 * 1000;
  let trade: { id: string };
  let t0: Date;

  // Bridge Four offers Alpha Two for Bravo; Bullet Club approves after Bridge Four filled its last MLB spot.
  beforeEach(async () => {
    await makeLeagueSettings({ mlbLimit: 3 });
    t0 = new Date();
    trade = await proposeTrade(A, { initiatingTeamId: A.teamId, assets: [swap(B, pB, A)], expiresInDays: 5 }, t0);
    await makePlayer({ teamId: A.teamId, lastName: 'Filler' });
  });
  const approvalOf = (teamId: string) => prisma.tradeApproval.findFirstOrThrow({ where: { tradeId: trade.id, teamId } });
  const ownerOf = async (id: string) => (await prisma.player.findUniqueOrThrow({ where: { id } })).teamId;

  it("keeps the final approval, alerts the stuck team, and gives it 24 hours", async () => {
    const result = await approveTrade(B, { tradeId: trade.id }, t0);

    expect(result).toMatchObject({ executed: false, alerted: [{ teamId: A.teamId, teamName: 'Bridge Four' }] });
    expect((await approvalOf(B.teamId)).status).toBe('APPROVED');
    expect((await approvalOf(A.teamId)).blockedAt).toEqual(t0);
    expect((await tradeRow(trade.id)).expiresAt).toEqual(new Date(t0.getTime() + 24 * HOUR));
    expect(await ownerOf(pB)).toBe(B.teamId);
    expect(await lockedPlayers()).toEqual(['Bravo']);
  });

  it('completes when the stuck team updates its moves', async () => {
    await approveTrade(B, { tradeId: trade.id }, t0);

    const result = await updateMoves(A, { tradeId: trade.id, correspondingMoves: { drops: [pA2] } }, t0);

    expect(result.executed).toBe(true);
    expect(await ownerOf(pB)).toBe(A.teamId);
    expect(await ownerOf(pA2)).toBeNull();
    expect((await approvalOf(A.teamId)).blockedAt).toBeNull();
  });

  it('completes when the stuck team made room elsewhere and just confirms', async () => {
    await approveTrade(B, { tradeId: trade.id }, t0);
    await prisma.player.updateMany({ where: { lastName: 'Filler' }, data: { teamId: null } });
    expect((await updateMoves(A, { tradeId: trade.id }, t0)).executed).toBe(true);
  });

  it("refuses an update that still doesn't work, and keeps the trade held", async () => {
    await approveTrade(B, { tradeId: trade.id }, t0);
    expect(await message(updateMoves(A, { tradeId: trade.id }, t0))).toMatch(/over a limit: MLB is over its limit \(4\/3\)/);
    expect((await tradeRow(trade.id)).status).toBe('PENDING');
  });

  it("alerts a team whose roster went wrong while the other was fixing, with a fresh 24 hours", async () => {
    await approveTrade(B, { tradeId: trade.id }, t0);
    await makePlayer({ teamId: B.teamId, status: 'IL' });
    await makeLeagueSettings({ mlbLimit: 3, ilLimit: 0 });
    const later = new Date(t0.getTime() + 5 * HOUR);

    const result = await updateMoves(A, { tradeId: trade.id, correspondingMoves: { drops: [pA2] } }, later);

    expect(result).toMatchObject({ executed: false, alerted: [{ teamName: 'Bullet Club' }] });
    expect(result.status).toBe('Waiting on Bullet Club to adjust its roster.');
    expect((await approvalOf(B.teamId)).blockedAt).toEqual(later);
    expect((await approvalOf(A.teamId)).blockedAt).toBeNull();
    expect((await tradeRow(trade.id)).expiresAt).toEqual(new Date(later.getTime() + 24 * HOUR));
  });

  it("doesn't alert a team twice or extend its time while it stays stuck", async () => {
    await approveTrade(B, { tradeId: trade.id }, t0);
    await prisma.tradeApproval.updateMany({ where: { tradeId: trade.id, teamId: A.teamId }, data: { correspondingMoves: { drops: [pC] } } });
    // Bullet Club confirms again; Bridge Four is still stuck.
    const result = await updateMoves(B, { tradeId: trade.id }, new Date(t0.getTime() + HOUR));
    expect(result).toMatchObject({ executed: false, alerted: [] });
    expect((await tradeRow(trade.id)).expiresAt).toEqual(new Date(t0.getTime() + 24 * HOUR));
  });

  it('expires 24 hours after the alert if nothing changes', async () => {
    await approveTrade(B, { tradeId: trade.id }, t0);
    await expireStaleTrades(new Date(t0.getTime() + 25 * HOUR));
    expect((await tradeRow(trade.id)).status).toBe('EXPIRED');
    expect(await lockedPlayers()).toEqual([]);
  });

  it('no team can withdraw, decline or counter once every team has approved', async () => {
    await approveTrade(B, { tradeId: trade.id }, t0);
    expect(await message(declineTrade(A, { tradeId: trade.id }, t0))).toMatch(/Every team has approved this trade/);
    expect(await message(declineTrade(B, { tradeId: trade.id }, t0))).toMatch(/Every team has approved this trade/);
    await rejects(proposeTrade(B, { initiatingTeamId: B.teamId, assets: [swap(B, pB2, A)], counteringTradeId: trade.id }, t0), 409);
    expect((await tradeRow(trade.id)).status).toBe('PENDING');
  });

  it('refuses updates after the trade deadline: no trade if it is not complete by then', async () => {
    await approveTrade(B, { tradeId: trade.id }, t0);
    await makeLeagueSettings({ mlbLimit: 3, tradeDeadline: new Date(t0.getTime() + HOUR) });
    await rejects(updateMoves(A, { tradeId: trade.id, correspondingMoves: { drops: [pA2] } }, new Date(t0.getTime() + 2 * HOUR)), 403);
    expect(await ownerOf(pB)).toBe(B.teamId);
  });

  it('refuses an update to a trade still waiting on approvals, or from an outsider', async () => {
    await rejects(updateMoves(A, { tradeId: trade.id }, t0), 409);
    await approveTrade(B, { tradeId: trade.id }, t0);
    await rejects(updateMoves(C, { tradeId: trade.id }, t0), 403);
  });
});
