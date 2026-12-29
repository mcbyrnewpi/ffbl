import { beforeEach, describe, expect, it } from 'vitest';
import type { Role } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { makeLeagueSettings, makeManager, makePick, makePlayer, makeTeam, makeUser } from '@/server/test/factories';
import { HttpError } from '@/server/http';
import { proposeTrade, approveTrade, type Actor } from '@/server/trades/engine';
import { forfeitPick, makePick as draft, restorePick, undoPick } from './service';

let A: Actor, B: Actor;
let commish: { id: string; role: Role; teamId: null; isPrimaryManager: boolean };
let first: string, second: string, third: string;

const viewer = (a: Actor) => ({ id: a.userId, role: 'OWNER' as const, teamId: a.teamId, isPrimaryManager: true });
const refusal = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: unknown) => (e instanceof HttpError ? { status: e.status, message: e.message } : Promise.reject(e)),
  );

async function actor(name: string): Promise<Actor> {
  const team = await makeTeam({ name });
  return { teamId: team.id, userId: (await makeManager(team.id, { name: `${name} GM` })).id };
}

beforeEach(async () => {
  await makeLeagueSettings({ currentSeason: 2026, isDraftOpen: true });
  A = await actor('Bridge Four');
  B = await actor('Bullet Club');
  commish = { id: (await makeUser({ role: 'COMMISH' })).id, role: 'COMMISH', teamId: null, isPrimaryManager: false };
  // The 2027 draft: A picks 1st and 3rd, B 2nd.
  first = (await makePick(A.teamId, { year: 2027, round: 1, pickNumber: 1 })).id;
  second = (await makePick(B.teamId, { year: 2027, round: 1, pickNumber: 2 })).id;
  third = (await makePick(A.teamId, { year: 2027, round: 2, pickNumber: 3 })).id;
});

const freeAgent = async (data: Parameters<typeof makePlayer>[0] = {}) => (await makePlayer({ teamId: null, level: 'AA', ...data })).id;

describe('makePick', () => {
  it('drafts a free agent onto the team, unplaced, and logs who did it', async () => {
    const p = await freeAgent();
    await draft(viewer(A), { draftPickId: first, playerId: p });

    expect(await prisma.player.findUniqueOrThrow({ where: { id: p } })).toMatchObject({ teamId: A.teamId, level: null, status: 'ACTIVE' });
    expect((await prisma.draftPick.findUniqueOrThrow({ where: { id: first } })).playerId).toBe(p);
    expect(await prisma.transaction.findFirstOrThrow({ where: { playerId: p } })).toMatchObject({
      type: 'DRAFT',
      draftPickId: first,
      teamId: A.teamId,
      actorUserId: A.userId,
      fromTeamId: null,
      toTeamId: A.teamId,
      details: 'Drafted in Round 1, Pick 1',
    });
  });

  it('only takes the pick on the clock', async () => {
    expect(await refusal(draft(viewer(A), { draftPickId: third, playerId: await freeAgent() }))).toEqual({ status: 409, message: "It isn't this pick's turn yet." });
  });

  it("refuses another team's pick, naming who owns it now", async () => {
    await draft(viewer(A), { draftPickId: first, playerId: await freeAgent() });
    expect(await refusal(draft(viewer(A), { draftPickId: second, playerId: await freeAgent() }))).toEqual({ status: 403, message: 'This pick belongs to Bullet Club.' });
  });

  it('refuses while the draft is paused', async () => {
    await makeLeagueSettings({ isDraftOpen: false });
    expect(await refusal(draft(viewer(A), { draftPickId: first, playerId: await freeAgent() }))).toEqual({ status: 409, message: 'The draft is paused.' });
  });

  it('refuses until the draft order is set', async () => {
    await prisma.draftPick.update({ where: { id: third }, data: { pickNumber: null } });
    expect(await refusal(draft(viewer(A), { draftPickId: first, playerId: await freeAgent() }))).toEqual({ status: 409, message: "The draft order isn't set yet." });
  });

  it('refuses a pick already made, a rostered player and a retired one', async () => {
    const p = await freeAgent();
    await draft(viewer(A), { draftPickId: first, playerId: p });
    expect(await refusal(draft(viewer(A), { draftPickId: first, playerId: await freeAgent() }))).toEqual({ status: 409, message: 'This pick has already been made.' });

    const owned = (await makePlayer({ teamId: A.teamId, firstName: 'Owned', lastName: 'Guy' })).id;
    expect(await refusal(draft(viewer(B), { draftPickId: second, playerId: owned }))).toEqual({ status: 409, message: 'Owned Guy is already on a team.' });
    const retired = await freeAgent({ firstName: 'Old', lastName: 'Timer', status: 'RETIRED' });
    expect(await refusal(draft(viewer(B), { draftPickId: second, playerId: retired }))).toEqual({ status: 409, message: 'Old Timer is retired.' });
  });

  it('lets a co-manager pick', async () => {
    const co = await makeManager(A.teamId, { isPrimaryManager: false });
    await draft({ id: co.id, role: 'OWNER', teamId: A.teamId, isPrimaryManager: false }, { draftPickId: first, playerId: await freeAgent() });
    expect((await prisma.draftPick.findUniqueOrThrow({ where: { id: first } })).playerId).not.toBeNull();
  });

  it('lets the commissioner pick for any team, out of turn, while paused', async () => {
    await makeLeagueSettings({ isDraftOpen: false });
    const p = await freeAgent();
    await draft(commish, { draftPickId: third, playerId: p });
    expect((await prisma.player.findUniqueOrThrow({ where: { id: p } })).teamId).toBe(A.teamId);
    expect(await prisma.transaction.findFirstOrThrow({ where: { playerId: p } })).toMatchObject({ actorUserId: commish.id });
  });

  it('a pick traded while on the clock belongs to its new team', async () => {
    const trade = await proposeTrade(A, { initiatingTeamId: A.teamId, assets: [{ fromTeamId: A.teamId, toTeamId: B.teamId, draftPickId: first }] });
    await approveTrade(B, { tradeId: trade.id });

    expect(await refusal(draft(viewer(A), { draftPickId: first, playerId: await freeAgent() }))).toEqual({ status: 403, message: 'This pick belongs to Bullet Club.' });
    await draft(viewer(B), { draftPickId: first, playerId: await freeAgent() });
  });

  it('cancels pending offers that include the pick, and frees what they held', async () => {
    const held = (await makePlayer({ teamId: B.teamId })).id;
    const offer = await proposeTrade(A, {
      initiatingTeamId: A.teamId,
      assets: [
        { fromTeamId: A.teamId, toTeamId: B.teamId, draftPickId: first },
        { fromTeamId: B.teamId, toTeamId: A.teamId, playerId: held },
      ],
    });

    await draft(viewer(A), { draftPickId: first, playerId: await freeAgent() });

    expect(await prisma.trade.findUniqueOrThrow({ where: { id: offer.id } })).toMatchObject({
      status: 'CANCELLED',
      cancelReason: 'PICK_USED',
      cancelledByTeamId: A.teamId,
    });
    expect((await prisma.draftPick.findUniqueOrThrow({ where: { id: first } })).isTradeLocked).toBe(false);
  });

  it('waits on a trade every team has approved, unless the commissioner makes the pick', async () => {
    // Bridge Four's last MLB spot fills after it offers the pick, so when Bullet Club approves
    // the trade is held for Bridge Four to make room (the engine's 4e pattern).
    await makeLeagueSettings({ enforceRosterLimits: true, mlbLimit: 1 });
    const incoming = (await makePlayer({ teamId: B.teamId, level: 'MLB' })).id;
    const trade = await proposeTrade(A, {
      initiatingTeamId: A.teamId,
      assets: [
        { fromTeamId: A.teamId, toTeamId: B.teamId, draftPickId: first },
        { fromTeamId: B.teamId, toTeamId: A.teamId, playerId: incoming },
      ],
    });
    await makePlayer({ teamId: A.teamId, level: 'MLB' });
    const result = await approveTrade(B, { tradeId: trade.id });
    expect(result.executed).toBe(false);

    expect(await refusal(draft(viewer(A), { draftPickId: first, playerId: await freeAgent() }))).toEqual({
      status: 409,
      message: "Bridge Four's 2027 1st · pick #1 is in a trade every team has approved. It can be used once that trade completes or expires, or the commissioner can make this pick.",
    });
    await draft(commish, { draftPickId: first, playerId: await freeAgent() });
    expect((await prisma.trade.findUniqueOrThrow({ where: { id: trade.id } })).status).toBe('CANCELLED');
  });
});

describe('undoPick', () => {
  it('lets only the commissioner undo, and takes the player and the log entry back', async () => {
    const p = await freeAgent();
    await draft(viewer(A), { draftPickId: first, playerId: p });

    expect(await refusal(undoPick(viewer(A), { draftPickId: first }))).toMatchObject({ status: 403 });
    await undoPick(commish, { draftPickId: first });

    expect((await prisma.player.findUniqueOrThrow({ where: { id: p } })).teamId).toBeNull();
    expect(await prisma.draftPick.findUniqueOrThrow({ where: { id: first } })).toMatchObject({ playerId: null, pickTime: null });
    expect(await prisma.transaction.count({ where: { draftPickId: first } })).toBe(0);
  });

  it('refuses a pick not yet made', async () => {
    expect(await refusal(undoPick(commish, { draftPickId: first }))).toEqual({ status: 400, message: 'No player has been drafted with this pick.' });
  });
});

describe('undoPick after the player has moved on', () => {
  // Undo is for a mistaken pick, fixed straight away. Once the player has been placed, traded or
  // offered, roster moves and trades are the way to change things (owner, 2026-12-23).
  let p: string;
  beforeEach(async () => {
    p = await freeAgent({ firstName: 'Eli', lastName: 'Willits' });
    await draft(viewer(A), { draftPickId: first, playerId: p });
  });

  it('refuses once he has been placed', async () => {
    await prisma.player.update({ where: { id: p }, data: { level: 'A' } });
    expect(await refusal(undoPick(commish, { draftPickId: first }))).toEqual({
      status: 409,
      message: 'Eli Willits has been placed since the pick. Use roster moves instead.',
    });
    expect((await prisma.draftPick.findUniqueOrThrow({ where: { id: first } })).playerId).toBe(p);
  });

  it('refuses once he has been traded, rather than taking him off his new team', async () => {
    await prisma.player.update({ where: { id: p }, data: { teamId: B.teamId } });
    expect(await refusal(undoPick(commish, { draftPickId: first }))).toEqual({
      status: 409,
      message: 'Eli Willits has been traded since the pick. Use roster moves instead.',
    });
    expect((await prisma.player.findUniqueOrThrow({ where: { id: p } })).teamId).toBe(B.teamId);
  });

  it('refuses while he is in a pending offer', async () => {
    await proposeTrade(A, { initiatingTeamId: A.teamId, assets: [{ fromTeamId: A.teamId, toTeamId: B.teamId, playerId: p }] });
    expect(await refusal(undoPick(commish, { draftPickId: first }))).toEqual({
      status: 409,
      message: 'Eli Willits is in a pending trade. It has to be withdrawn or declined before the pick can be undone.',
    });
  });
});

describe('forfeiting a pick (docked as a punishment)', () => {
  const reason = 'Late roster submission, 2026';

  it('lets only the commissioner dock a pick, keeps it on the board and logs it', async () => {
    expect(await refusal(forfeitPick(viewer(A), { draftPickId: first, reason }))).toMatchObject({ status: 403 });
    await forfeitPick(commish, { draftPickId: first, reason });

    expect(await prisma.draftPick.findUniqueOrThrow({ where: { id: first } })).toMatchObject({ forfeitReason: reason, playerId: null, currentOwnerId: A.teamId });
    expect(await prisma.transaction.findFirstOrThrow({ where: { draftPickId: first } })).toMatchObject({
      type: 'FORFEIT_PICK',
      teamId: A.teamId,
      actorUserId: commish.id,
      details: `Bridge Four's 2027 1st · pick #1 forfeited: ${reason}`,
    });
  });

  it('moves the clock past it', async () => {
    await forfeitPick(commish, { draftPickId: first, reason });
    await draft(viewer(B), { draftPickId: second, playerId: await freeAgent() });
    expect(await refusal(draft(commish, { draftPickId: first, playerId: await freeAgent() }))).toEqual({
      status: 409,
      message: 'This pick was forfeited. The commissioner can restore it first.',
    });
  });

  it('cancels offers that include it, and it can no longer be traded', async () => {
    const offer = await proposeTrade(A, { initiatingTeamId: A.teamId, assets: [{ fromTeamId: A.teamId, toTeamId: B.teamId, draftPickId: first }] });
    await forfeitPick(commish, { draftPickId: first, reason });

    expect(await prisma.trade.findUniqueOrThrow({ where: { id: offer.id } })).toMatchObject({ status: 'CANCELLED', cancelReason: 'PICK_FORFEITED' });
    expect((await prisma.draftPick.findUniqueOrThrow({ where: { id: first } })).isTradeLocked).toBe(false);
    expect(await refusal(proposeTrade(A, { initiatingTeamId: A.teamId, assets: [{ fromTeamId: A.teamId, toTeamId: B.teamId, draftPickId: first }] }))).toEqual({
      status: 409,
      message: "Bridge Four's 2027 1st was forfeited.",
    });
  });

  it('refuses a used pick or one already forfeited, and needs a reason', async () => {
    await forfeitPick(commish, { draftPickId: first, reason });
    expect(await refusal(forfeitPick(commish, { draftPickId: first, reason }))).toEqual({ status: 409, message: 'This pick is already forfeited.' });
    await draft(viewer(B), { draftPickId: second, playerId: await freeAgent() });
    expect(await refusal(forfeitPick(commish, { draftPickId: second, reason }))).toEqual({ status: 409, message: 'This pick has already been used.' });
    expect(await refusal(forfeitPick(commish, { draftPickId: third, reason: '  ' }))).toEqual({ status: 400, message: 'Give a reason for docking the pick.' });
  });

  it('restores it, back on the clock if its turn has come, and logs that', async () => {
    await forfeitPick(commish, { draftPickId: first, reason });
    expect(await refusal(restorePick(viewer(A), { draftPickId: first }))).toMatchObject({ status: 403 });
    await restorePick(commish, { draftPickId: first });

    expect(await prisma.draftPick.findUniqueOrThrow({ where: { id: first } })).toMatchObject({ forfeitedAt: null, forfeitReason: null });
    expect(await prisma.transaction.findFirstOrThrow({ where: { draftPickId: first, type: 'RESTORE_PICK' } })).toMatchObject({ actorUserId: commish.id });
    await draft(viewer(A), { draftPickId: first, playerId: await freeAgent() });
    expect(await refusal(restorePick(commish, { draftPickId: third }))).toEqual({ status: 409, message: 'This pick is not forfeited.' });
  });
});

describe('the database', () => {
  it('holds one pick per team per round per draft (DB4)', async () => {
    await expect(makePick(A.teamId, { year: 2027, round: 1 })).rejects.toThrow();
  });
});
