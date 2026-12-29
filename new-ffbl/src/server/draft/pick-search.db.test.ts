import { describe, expect, it } from 'vitest';
import { prisma } from '@/lib/prisma';
import type { Viewer } from '@/server/auth';
import { makeLeagueSettings, makeManager, makePick, makePlayer, makeSeason, makeTeam } from '@/server/test/factories';
import { searchPicks } from './pick-search';

/** 2027 draft: Alpha won 2026, Bravo was last, so Bravo picks first. */
async function league() {
  await makeSeason(2026);
  await makeSeason(2027, { phase: 'POST_COMPLIANCE' });
  await makeLeagueSettings({ activeSeason: 2027 });
  const a = await makeTeam({ name: 'Alpha' });
  const b = await makeTeam({ name: 'Bravo' });
  for (const [t, regularSeasonRank] of [
    [a, 1],
    [b, 2],
  ] as const) {
    await prisma.seasonStanding.create({ data: { year: 2026, teamId: t.id, teamName: t.name, regularSeasonRank, wins: 0, losses: 0 } });
  }
  const user = await makeManager(a.id);
  const viewer: Viewer = { id: user.id, role: 'OWNER', teamId: a.id, isPrimaryManager: true };
  return { a, b, viewer };
}

describe('searchPicks', () => {
  it('finds the first overall pick with its owner, and what the viewer can do with it', async () => {
    const { a, b, viewer } = await league();
    const first = await makePick(b.id, { year: 2027, round: 1, currentOwnerId: b.id });
    await makePick(a.id, { year: 2027, round: 1 });
    const results = await searchPicks(viewer, '1st overall');
    expect(results).toEqual([expect.objectContaining({ id: first.id, name: "Bravo's 2027 1st · est. pick #1", currentTeamId: b.id, currentTeamName: 'Bravo', action: 'trade' })]);
  });

  it('lists a round in draft order and skips used and forfeited picks', async () => {
    const { a, b, viewer } = await league();
    const player = await makePlayer({});
    await makePick(a.id, { year: 2027, round: 2, playerId: player.id });
    await makePick(b.id, { year: 2027, round: 2, forfeitedAt: new Date() });
    const later = await makePick(a.id, { year: 2028, round: 1 });
    const bFirst = await makePick(b.id, { year: 2027, round: 1 });
    const aFirst = await makePick(a.id, { year: 2027, round: 1 });
    expect((await searchPicks(viewer, 'round 1')).map((r) => r.id)).toEqual([bFirst.id, aFirst.id, later.id]);
    expect(await searchPicks(viewer, 'round 2')).toEqual([]);
  });

  it('gives your own pick no trade action, and ignores searches that are not about picks', async () => {
    const { a, viewer } = await league();
    await makePick(a.id, { year: 2027, round: 1 });
    expect((await searchPicks(viewer, 'alpha 1st'))[0]).toMatchObject({ action: 'none' });
    expect(await searchPicks(viewer, 'alpha')).toEqual([]);
  });
});
