import { beforeEach, describe, expect, it } from 'vitest';
import type { Viewer } from '@/server/auth';
import { makeLeagueSettings, makeManager, makePick, makePlayer, makeTeam } from '@/server/test/factories';
import { loadBuilderData } from './builder-data';
import { proposeTrade, type Actor } from './engine';

let A: Actor, B: Actor;

const actor = async (name: string) => {
  const team = await makeTeam({ name });
  return { teamId: team.id, userId: (await makeManager(team.id)).id };
};
const viewer = (a: Actor): Viewer => ({ id: a.userId, role: 'OWNER', teamId: a.teamId, isPrimaryManager: true });

const season = (group: 'hitting' | 'pitching', stat: Record<string, string | number>) => ({
  type: { displayName: 'season' },
  group: { displayName: group },
  splits: [{ season: '2026', stat }],
});

beforeEach(async () => {
  await makeLeagueSettings({ mlbLimit: 25, aaaLimit: 6, tradeDeadline: new Date('2027-08-01T04:00:00Z') });
  [A, B] = [await actor('Alpha'), await actor('Bravo')];
});

describe('loadBuilderData', () => {
  it('sends one line per player, never the stored MLB profile', async () => {
    const hitter = await makePlayer({
      teamId: A.teamId,
      firstName: 'Sam',
      lastName: 'Hitter',
      birthdate: new Date('2000-06-15T00:00:00Z'),
      mlbRawData: {
        primaryPosition: { abbreviation: 'SS' },
        stats: [season('hitting', { avg: '.284', homeRuns: 12, ops: '.812' }), { type: { displayName: 'career' }, group: { displayName: 'hitting' }, splits: [] }],
        bigBlob: 'x'.repeat(10_000),
      },
    });
    const prospect = await makePlayer({ teamId: B.teamId, level: 'AA', prospectRank: 16, prospectEta: '2027' });
    await makePlayer({ firstName: 'Free', lastName: 'Agent' }); // no team: not tradeable here

    const data = await loadBuilderData(viewer(A), {}, new Date('2027-06-01T12:00:00Z'));

    expect(data.players.map((p) => p.id).sort()).toEqual([hitter.id, prospect.id].sort());
    expect(data.players.find((p) => p.id === hitter.id)).toMatchObject({
      name: 'Sam Hitter',
      teamId: A.teamId,
      position: 'SS',
      level: 'MLB',
      status: 'ACTIVE',
      age: 26,
      line: '2026 · .284 AVG · 12 HR · .812 OPS',
      rank: null,
      isTradeLocked: false,
    });
    expect(data.players.find((p) => p.id === prospect.id)).toMatchObject({ level: 'AA', line: null, rank: 16, eta: '2027' });
    expect(JSON.stringify(data)).not.toContain('bigBlob');
    expect(data.viewerTeamId).toBe(A.teamId);
    expect(data.teams.map((t) => t.name)).toEqual(['Alpha', 'Bravo']);
    expect(data.settings).toMatchObject({ mlbLimit: 25, aaaLimit: 6, enforceRosterLimits: true });
    expect(data.deadlinePassed).toBe(false);
    expect((await loadBuilderData(viewer(A), {}, new Date('2027-08-02T12:00:00Z'))).deadlinePassed).toBe(true);
  });

  it('lists unused picks with their teams', async () => {
    const pick = await makePick(A.teamId, { year: 2027, round: 2, currentOwnerId: B.teamId });
    const used = await makePick(A.teamId, { playerId: (await makePlayer()).id });
    await makePick(A.teamId, { round: 3, forfeitedAt: new Date(), forfeitReason: 'Docked' });
    const data = await loadBuilderData(viewer(A));
    expect(data.picks).toEqual([expect.objectContaining({ id: pick.id, year: 2027, round: 2, originalTeamId: A.teamId, currentTeamId: B.teamId, isTradeLocked: false, spot: null })]);
    expect(data.picks.some((k) => k.id === used.id)).toBe(false);
  });

  it('locks assets in a live trade, and a counter frees its own', async () => {
    const offered = await makePlayer({ teamId: A.teamId });
    const trade = await proposeTrade(A, { initiatingTeamId: A.teamId, assets: [{ fromTeamId: A.teamId, toTeamId: B.teamId, playerId: offered.id }], expiresInDays: 3 });

    const plain = await loadBuilderData(viewer(B));
    expect(plain.players.find((p) => p.id === offered.id)).toMatchObject({ isTradeLocked: true, pendingTradeId: trade.id });
    expect(plain.counter).toBeNull();

    const counter = await loadBuilderData(viewer(B), { counterTradeId: trade.id });
    expect(counter.players.find((p) => p.id === offered.id)).toMatchObject({ isTradeLocked: false });
    expect(counter.counter).toEqual({ tradeId: trade.id, assets: [{ kind: 'PLAYER', id: offered.id, fromTeamId: A.teamId, toTeamId: B.teamId }] });
  });

  it("ignores a counter for a trade the viewer can't see", async () => {
    const C = await actor('Charlie');
    const offered = await makePlayer({ teamId: A.teamId });
    const trade = await proposeTrade(A, { initiatingTeamId: A.teamId, assets: [{ fromTeamId: A.teamId, toTeamId: B.teamId, playerId: offered.id }], expiresInDays: 3 });

    const data = await loadBuilderData(viewer(C), { counterTradeId: trade.id });
    expect(data.counter).toBeNull();
    expect(data.players.find((p) => p.id === offered.id)).toMatchObject({ isTradeLocked: true, pendingTradeId: null });
  });
});
