import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '@/lib/prisma';
import type { Viewer } from '@/server/auth';
import { makeLeagueSettings, makeManager, makePlayer, makeProspect, makeTeam } from '@/server/test/factories';
import { loadAcceptMoves } from './accept-moves';
import { approveTrade, declineTrade, proposeTrade, type Actor } from './engine';

let A: Actor, B: Actor, C: Actor;
let mine: string, theirs: string, prospect: string;

const actor = async (name: string) => {
  const team = await makeTeam({ name });
  return { teamId: team.id, userId: (await makeManager(team.id)).id };
};
const viewer = (a: Actor): Viewer => ({ id: a.userId, role: 'OWNER', teamId: a.teamId, isPrimaryManager: true });
const swap = (from: Actor, playerId: string, to: Actor) => ({ fromTeamId: from.teamId, toTeamId: to.teamId, playerId });

beforeEach(async () => {
  await makeLeagueSettings({ mlbLimit: 3, aaaLimit: 6 });
  [A, B, C] = [await actor('Alpha'), await actor('Bravo'), await actor('Charlie')];
  mine = (await makePlayer({ teamId: B.teamId, firstName: 'Bea', lastName: 'Keeper' })).id;
  theirs = (await makePlayer({ teamId: A.teamId, firstName: 'Al', lastName: 'Veteran' })).id;
  prospect = (await makeProspect({ teamId: A.teamId, firstName: 'Pat', lastName: 'Prospect', level: 'AA' })).id;
});

describe('loadAcceptMoves', () => {
  it('gives a team that still has to respond its roster, the players coming in and their legal levels', async () => {
    const trade = await proposeTrade(A, { initiatingTeamId: A.teamId, assets: [swap(A, theirs, B), swap(A, prospect, B), swap(B, mine, A)] });

    const data = await loadAcceptMoves(viewer(B), trade.id);

    expect(data).toMatchObject({ mode: 'approve', teamId: B.teamId, initialMoves: null, settings: { mlbLimit: 3, aaaLimit: 6 } });
    expect(data!.roster.map((p) => p.name)).toEqual(['Bea Keeper']);
    expect(data!.incoming.map((p) => p.name).sort()).toEqual(['Al Veteran', 'Pat Prospect']);
    expect(data!.assets).toHaveLength(3);
    // The prospect may go anywhere in the minors; the unlinked veteran is MLB only.
    const legal = (id: string) => data!.options[id].filter((o) => o.ok).map((o) => o.level);
    expect(legal(prospect)).toEqual(expect.arrayContaining(['AAA', 'AA', 'A']));
    expect(legal(theirs)).toEqual(['MLB']);
    expect(Object.keys(data!.options).sort()).toEqual([mine, theirs, prospect].sort());
  });

  it('is null for teams with nothing to do', async () => {
    const trade = await proposeTrade(A, { initiatingTeamId: A.teamId, assets: [swap(A, theirs, B)] });

    expect(await loadAcceptMoves(viewer(A), trade.id)).toBeNull(); // proposed it, so already approved
    expect(await loadAcceptMoves(viewer(C), trade.id)).toBeNull(); // not in the trade
    expect(await loadAcceptMoves(null, trade.id)).toBeNull();
    expect(await loadAcceptMoves(viewer(B), 'no-such-trade')).toBeNull();

    await declineTrade(B, { tradeId: trade.id });
    expect(await loadAcceptMoves(viewer(B), trade.id)).toBeNull();
  });

  it('is null once the offer has expired', async () => {
    const t0 = new Date();
    const trade = await proposeTrade(A, { initiatingTeamId: A.teamId, assets: [swap(A, theirs, B)], expiresInDays: 1 }, t0);
    expect(await loadAcceptMoves(viewer(B), trade.id, new Date(t0.getTime() + 2 * 86_400_000))).toBeNull();
  });

  it('starts a held team from its earlier moves, with its own move players free to change', async () => {
    // Alpha asks for Bea, dropping a spare to make room; two more MLB players join Alpha before Bravo approves.
    const t0 = new Date();
    const spare = (await makePlayer({ teamId: A.teamId, lastName: 'Spare' })).id;
    const moves = { drops: [spare], levelChanges: [], statusChanges: [], placements: [{ playerId: mine, level: 'MLB' as const }] };
    const trade = await proposeTrade(A, { initiatingTeamId: A.teamId, assets: [swap(B, mine, A)], correspondingMoves: moves }, t0);
    await makePlayer({ teamId: A.teamId, lastName: 'Filler' });
    await makePlayer({ teamId: A.teamId, lastName: 'Filler' });
    await approveTrade(B, { tradeId: trade.id }, t0);

    expect(await loadAcceptMoves(viewer(B), trade.id, t0)).toBeNull(); // approved and not the stuck team

    const held = await loadAcceptMoves(viewer(A), trade.id, t0);
    expect(held).toMatchObject({ mode: 'update', teamId: A.teamId });
    expect(held!.initialMoves).toEqual(moves);
    expect(held!.incoming.map((p) => p.name)).toEqual(['Bea Keeper']);
    // Its own drop is held by this trade, but it's the trade being changed, so it stays free.
    expect(held!.roster.find((p) => p.id === spare)).toMatchObject({ isTradeLocked: false });
  });

  it('says until when a 60-day IL player can only be dropped', async () => {
    const now = new Date('2027-06-01T12:00:00Z');
    const hurt = await makePlayer({ teamId: B.teamId, status: 'IL_60', il60UnlockDate: new Date('2027-07-15T04:00:00Z') });
    const healed = await makePlayer({ teamId: B.teamId, status: 'IL_60', il60UnlockDate: new Date('2027-05-01T04:00:00Z') });
    const trade = await proposeTrade(A, { initiatingTeamId: A.teamId, assets: [swap(A, theirs, B)] }, now);

    const data = await loadAcceptMoves(viewer(B), trade.id, now);
    expect(data!.roster.find((p) => p.id === hurt.id)!.il60Until).toBe('2027-07-15T04:00:00.000Z');
    expect(data!.roster.find((p) => p.id === healed.id)!.il60Until).toBeNull();
    expect(await prisma.player.count({ where: { teamId: B.teamId } })).toBe(3);
  });
});
