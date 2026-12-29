import { describe, expect, it } from 'vitest';
import { prisma } from '@/lib/prisma';
import type { Viewer } from '@/server/auth';
import { makeLeagueSettings, makeManager, makePick, makePlayer, makeSeason, makeTeam, makeUser } from '@/server/test/factories';
import { loadDraftOrder, loadDraftSlots, saveDraftOrder } from './order';

const commish = async (): Promise<Viewer> => ({ id: (await makeUser({ role: 'COMMISH' })).id, role: 'COMMISH', teamId: null, isPrimaryManager: false });

/** 2027 draft, ordered from 2026 standings: A won, B second, C has no standings row. */
async function league() {
  await makeSeason(2026);
  await makeSeason(2027, { phase: 'POST_COMPLIANCE' });
  await makeLeagueSettings({ activeSeason: 2027 });
  const a = await makeTeam({ name: 'Alpha' });
  const b = await makeTeam({ name: 'Bravo' });
  const c = await makeTeam({ name: 'Charlie' });
  await prisma.seasonStanding.create({ data: { year: 2026, teamId: a.id, teamName: a.name, regularSeasonRank: 1, wins: 90, losses: 72 } });
  await prisma.seasonStanding.create({ data: { year: 2026, teamId: b.id, teamName: b.name, regularSeasonRank: 2, wins: 80, losses: 82 } });
  for (const t of [a, b, c]) for (const round of [1, 2]) await makePick(t.id, { year: 2027, round });
  return { a, b, c };
}

describe('loadDraftOrder', () => {
  it('starts from reversed standings, with teams missing from them last, until an order is saved', async () => {
    const { a, b, c } = await league();
    expect(await loadDraftOrder()).toMatchObject({
      year: 2027,
      standingsYear: 2026,
      rankSource: 'regularSeason',
      saved: false,
      locked: false,
      teams: [
        { teamId: b.id, rank: 2 },
        { teamId: a.id, rank: 1 },
        { teamId: c.id, rank: null },
      ],
    });
  });

  it('uses final ranks once every team has one', async () => {
    const { a, b, c } = await league();
    await prisma.seasonStanding.create({ data: { year: 2026, teamId: c.id, teamName: c.name, regularSeasonRank: 3, wins: 70, losses: 92 } });
    expect((await loadDraftOrder()).rankSource).toBe('regularSeason');
    for (const [t, finalRank] of [[a, 3], [b, 1], [c, 2]] as const) {
      await prisma.seasonStanding.update({ where: { year_teamId: { year: 2026, teamId: t.id } }, data: { finalRank } });
    }
    const order = await loadDraftOrder();
    expect(order.rankSource).toBe('final');
    expect(order.teams.map((t) => [t.teamId, t.rank])).toEqual([
      [a.id, 3],
      [c.id, 2],
      [b.id, 1],
    ]);
  });

  it('shows the saved order, not the standings, once saved', async () => {
    const { a, b, c } = await league();
    await saveDraftOrder(await commish(), { year: 2027, orderedTeamIds: [c.id, a.id, b.id] });
    const order = await loadDraftOrder();
    expect(order.saved).toBe(true);
    expect(order.teams.map((t) => t.teamId)).toEqual([c.id, a.id, b.id]);
  });
});

describe('loadDraftSlots', () => {
  it('estimates the next draft from the standings, worst first, once every team has a rank', async () => {
    const { a, b, c } = await league();
    expect(await loadDraftSlots()).toBeNull();
    await prisma.seasonStanding.create({ data: { year: 2026, teamId: c.id, teamName: c.name, regularSeasonRank: 3, wins: 70, losses: 92 } });
    expect(await loadDraftSlots()).toEqual({ year: 2027, teamCount: 3, slot: new Map([[c.id, 1], [b.id, 2], [a.id, 3]]) });
  });
});

describe('saveDraftOrder', () => {
  it('numbers every pick by its original team’s slot, round after round', async () => {
    const { a, b, c } = await league();
    await saveDraftOrder(await commish(), { year: 2027, orderedTeamIds: [c.id, a.id, b.id] });
    const picks = await prisma.draftPick.findMany({ where: { year: 2027 }, orderBy: { pickNumber: 'asc' }, select: { originalOwnerId: true, pickNumber: true } });
    expect(picks.map((p) => p.originalOwnerId)).toEqual([c.id, a.id, b.id, c.id, a.id, b.id]);
    expect(picks.map((p) => p.pickNumber)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('locks once the draft is open, or once a pick has been used', async () => {
    const { a, b, c } = await league();
    const viewer = await commish();
    const order = { year: 2027, orderedTeamIds: [a.id, b.id, c.id] };

    await prisma.leagueSettings.update({ where: { id: 1 }, data: { isDraftOpen: true } });
    expect((await loadDraftOrder()).locked).toBe(true);
    await expect(saveDraftOrder(viewer, order)).rejects.toMatchObject({ status: 409, message: 'The 2027 draft has started, so its order is locked.' });

    await prisma.leagueSettings.update({ where: { id: 1 }, data: { isDraftOpen: false } });
    const pick = await prisma.draftPick.findFirstOrThrow({ where: { year: 2027 } });
    await prisma.draftPick.update({ where: { id: pick.id }, data: { playerId: (await makePlayer({ teamId: a.id })).id } });
    await expect(saveDraftOrder(viewer, order)).rejects.toMatchObject({ status: 409 });
  });

  it('needs every team exactly once, and the commissioner', async () => {
    const { a, b, c } = await league();
    await expect(saveDraftOrder(await commish(), { year: 2027, orderedTeamIds: [a.id, b.id] })).rejects.toMatchObject({ status: 400 });
    await expect(saveDraftOrder(await commish(), { year: 2027, orderedTeamIds: [a.id, a.id, b.id] })).rejects.toMatchObject({ status: 400 });
    const manager: Viewer = { id: (await makeManager(a.id)).id, role: 'OWNER', teamId: a.id, isPrimaryManager: true };
    await expect(saveDraftOrder(manager, { year: 2027, orderedTeamIds: [a.id, b.id, c.id] })).rejects.toMatchObject({ status: 403 });
  });
});
