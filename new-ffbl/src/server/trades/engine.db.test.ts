import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '@/lib/prisma';
import { HttpError } from '@/server/http';
import { makeLeagueSettings, makeManager, makePick, makePlayer, makeTeam } from '@/server/test/factories';
import { approveTrade, declineTrade, proposeTrade, type Actor } from './engine';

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
    expect(await lockedPlayers()).toEqual([]);
    expect(await lockedPicks()).toBe(0);
  });

  it('applies every team\'s corresponding moves at execution and unlocks them', async () => {
    const trade = await proposeTrade(A, {
      initiatingTeamId: A.teamId,
      assets: [swap(B, pB, A)],
      correspondingMoves: { drops: [pA2], levelChanges: [], statusChanges: [] },
    });
    await approveTrade(B, { tradeId: trade.id, correspondingMoves: { drops: [], levelChanges: [{ playerId: pB2, newLevel: 'AAA' }], statusChanges: [] } });

    const dropped = await prisma.player.findUniqueOrThrow({ where: { id: pA2 } });
    const moved = await prisma.player.findUniqueOrThrow({ where: { id: pB2 } });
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

  it('keeps an asset locked when another live trade still holds it', async () => {
    // A offers Alpha to B (Alpha locked). C separately asks A for Alpha; A declines that one.
    await proposeTrade(A, { initiatingTeamId: A.teamId, assets: [swap(A, pA, B)] });
    const rival = await proposeTrade(C, { initiatingTeamId: C.teamId, assets: [swap(A, pA, C), swap(C, pC, A)] });

    await declineTrade(A, { tradeId: rival.id });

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
