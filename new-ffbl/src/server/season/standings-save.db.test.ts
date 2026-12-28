import { describe, expect, it } from 'vitest';
import { prisma } from '@/lib/prisma';
import type { Viewer } from '@/server/auth';
import { makeManager, makeTeam, makeUser } from '@/server/test/factories';
import { saveStandings } from './standings-save';

const commish = async (): Promise<Viewer> => ({ id: (await makeUser({ role: 'COMMISH' })).id, role: 'COMMISH', teamId: null, isPrimaryManager: false });

async function teams() {
  const a = await makeTeam({ name: 'Alpha' });
  const b = await makeTeam({ name: 'Bravo' });
  const rows = [
    { teamId: a.id, teamName: a.name, division: 'East', wins: 90, losses: 72, ties: 0, regularSeasonRank: 1, finalRank: 2, isPlayoffTeam: true },
    { teamId: b.id, teamName: b.name, division: 'East', wins: 80, losses: 81, ties: 1, regularSeasonRank: 2, finalRank: 1, isPlayoffTeam: true },
  ];
  return { a, b, rows };
}

describe('saveStandings', () => {
  it('saves both ranks and the win %, creating the season if needed, and updates on a second save', async () => {
    const { a, b, rows } = await teams();
    await saveStandings(await commish(), { year: 2026, rows });
    expect(await prisma.season.findUnique({ where: { year: 2026 } })).not.toBeNull();
    expect(await prisma.seasonStanding.findUniqueOrThrow({ where: { year_teamId: { year: 2026, teamId: b.id } } })).toMatchObject({
      regularSeasonRank: 2,
      finalRank: 1,
      pct: 80.5 / 162,
    });
    await saveStandings(await commish(), { year: 2026, rows: rows.map((r) => ({ ...r, finalRank: null })) });
    expect((await prisma.seasonStanding.findUniqueOrThrow({ where: { year_teamId: { year: 2026, teamId: a.id } } })).finalRank).toBeNull();
    expect(await prisma.seasonStanding.count()).toBe(2);
  });

  it('refuses repeated ranks, naming them, and saves nothing', async () => {
    const { rows } = await teams();
    await expect(saveStandings(await commish(), { year: 2026, rows: rows.map((r) => ({ ...r, regularSeasonRank: 1 })) })).rejects.toMatchObject({
      status: 400,
      message: 'Season rank 1 is used more than once: Alpha and Bravo.',
    });
    expect(await prisma.seasonStanding.count()).toBe(0);
  });

  it('is for the commissioner only', async () => {
    const { a, rows } = await teams();
    const manager: Viewer = { id: (await makeManager(a.id)).id, role: 'OWNER', teamId: a.id, isPrimaryManager: true };
    await expect(saveStandings(manager, { year: 2026, rows })).rejects.toMatchObject({ status: 403 });
  });
});
