import { beforeEach, describe, expect, it } from 'vitest';
import type { Viewer } from '@/server/auth';
import { makeLeagueSettings, makeManager, makePick, makePlayer, makeTeam } from '@/server/test/factories';
import { proposeTrade, type Actor } from './engine';
import { withPickTradeLocks, withTradeLocks } from './lock-view';

let A: Actor, B: Actor, C: Actor, traded: string, dropped: string, free: string, tradeId: string;

const actor = async () => {
  const team = await makeTeam();
  return { teamId: team.id, userId: (await makeManager(team.id)).id };
};
const viewer = (a: Actor, role: Viewer['role'] = 'OWNER'): Viewer => ({ id: a.userId, role, teamId: a.teamId, isPrimaryManager: true });

// A offers `traded` to B, and would drop `dropped` to make room.
const offer = async (now?: Date) => {
  const moves = { drops: [dropped], levelChanges: [], statusChanges: [] };
  const assets = [{ fromTeamId: A.teamId, toTeamId: B.teamId, playerId: traded }];
  tradeId = (await proposeTrade(A, { initiatingTeamId: A.teamId, assets, correspondingMoves: moves, expiresInDays: 1 }, now)).id;
};

beforeEach(async () => {
  await makeLeagueSettings();
  [A, B, C] = [await actor(), await actor(), await actor()];
  [traded, dropped, free] = [
    (await makePlayer({ teamId: A.teamId })).id,
    (await makePlayer({ teamId: A.teamId })).id,
    (await makePlayer({ teamId: A.teamId })).id,
  ];
});

/** [locked, linked trade] for the traded, dropped and free players. */
async function view(v: Viewer | null) {
  const rows = await withTradeLocks([{ id: traded }, { id: dropped }, { id: free }], v);
  return rows.map((r) => [r.isTradeLocked, r.pendingTradeId]);
}

describe('withTradeLocks', () => {
  it('links the owner to the trade for traded and planned-move players', async () => {
    await offer();
    expect(await view(viewer(A))).toEqual([[true, tradeId], [true, tradeId], [false, null]]);
  });

  it("links the other team for the traded player only: a planned drop is the owner's business", async () => {
    await offer();
    expect(await view(viewer(B))).toEqual([[true, tradeId], [true, null], [false, null]]);
  });

  it('gives teams outside the trade, and signed-out visitors, no link', async () => {
    await offer();
    const noLinks = [[true, null], [true, null], [false, null]];
    expect(await view(viewer(C))).toEqual(noLinks);
    expect(await view(null)).toEqual(noLinks);
  });

  it('lets the commissioner open the trade', async () => {
    await offer();
    expect((await view(viewer(C, 'COMMISH')))[0]).toEqual([true, tradeId]);
  });

  it('shows no lock once the offer has expired', async () => {
    await offer(new Date(Date.now() - 3 * 24 * 60 * 60 * 1000));
    expect(await view(viewer(A))).toEqual([[false, null], [false, null], [false, null]]);
  });
});

describe('withPickTradeLocks', () => {
  let mine: string, theirs: string, spare: string;

  // A offers its pick to B and asks for B's pick in return. A has approved by proposing; B hasn't.
  const pickSwap = async () => {
    [mine, spare] = [(await makePick(A.teamId)).id, (await makePick(A.teamId, { round: 2 })).id];
    theirs = (await makePick(B.teamId)).id;
    const assets = [
      { fromTeamId: A.teamId, toTeamId: B.teamId, draftPickId: mine },
      { fromTeamId: B.teamId, toTeamId: A.teamId, draftPickId: theirs },
    ];
    tradeId = (await proposeTrade(A, { initiatingTeamId: A.teamId, assets, expiresInDays: 1 })).id;
  };
  const view = async (v: Viewer | null) =>
    (await withPickTradeLocks([{ id: mine }, { id: theirs }, { id: spare }], v)).map((r) => [r.isTradeLocked, r.pendingTradeId]);

  it('locks an offered pick, linked for both teams in the trade', async () => {
    await pickSwap();
    expect((await view(viewer(A)))[0]).toEqual([true, tradeId]);
    expect((await view(viewer(B)))[0]).toEqual([true, tradeId]);
  });

  it("leaves a pick asked for unlocked until its team approves, and other picks alone", async () => {
    await pickSwap();
    expect((await view(viewer(A))).slice(1)).toEqual([[false, null], [false, null]]);
  });

  it('gives teams outside the trade, and signed-out visitors, no link', async () => {
    await pickSwap();
    expect((await view(viewer(C)))[0]).toEqual([true, null]);
    expect((await view(null))[0]).toEqual([true, null]);
  });
});
