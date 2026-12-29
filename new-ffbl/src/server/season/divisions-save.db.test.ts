import { describe, expect, it } from 'vitest';
import { prisma } from '@/lib/prisma';
import type { Viewer } from '@/server/auth';
import { makeManager, makeSeason, makeTeam, makeUser } from '@/server/test/factories';
import { loadDivisions, saveDivisions } from './divisions-save';
import { saveStandings } from './standings-save';

const commish = async (): Promise<Viewer> => ({ id: (await makeUser({ role: 'COMMISH' })).id, role: 'COMMISH', teamId: null, isPrimaryManager: false });
const row = (t: { id: string; name: string }, rank: number, division: string | null) => ({
  teamId: t.id,
  teamName: t.name,
  division,
  wins: 10,
  losses: 10,
  ties: 0,
  regularSeasonRank: rank,
  finalRank: null,
  isPlayoffTeam: false,
});

/** 2026 standings with divisions typed in, as older seasons have. */
async function league() {
  await makeSeason(2026);
  const a = await makeTeam({ name: 'Alpha' });
  const b = await makeTeam({ name: 'Bravo' });
  await prisma.seasonStanding.create({ data: { year: 2026, teamId: a.id, teamName: a.name, regularSeasonRank: 1, wins: 1, losses: 0, division: 'East' } });
  await prisma.seasonStanding.create({ data: { year: 2026, teamId: b.id, teamName: b.name, regularSeasonRank: 2, wins: 0, losses: 1, division: 'West' } });
  return { a, b };
}

describe('loadDivisions', () => {
  it("reads an older season's names from its standings, and starts the next season from them", async () => {
    const { a, b } = await league();
    expect(await loadDivisions(2026)).toEqual({ year: 2026, names: ['East', 'West'], byTeam: { [a.id]: 'East', [b.id]: 'West' } });
    expect(await loadDivisions(2027)).toEqual({ year: 2027, names: ['East', 'West'], byTeam: { [a.id]: 'East', [b.id]: 'West' } });
  });
});

describe('saveDivisions', () => {
  it("saves the season's list and carries renamed divisions' teams along", async () => {
    const { a, b } = await league();
    await saveDivisions(await commish(), {
      year: 2026,
      edits: [
        { from: 'East', name: 'Baron and the Baronettes' },
        { from: 'West', name: 'West' },
        { from: null, name: 'Central' },
      ],
    });
    expect((await prisma.season.findUniqueOrThrow({ where: { year: 2026 } })).divisions).toEqual(['Baron and the Baronettes', 'West', 'Central']);
    expect((await loadDivisions(2026)).byTeam).toEqual({ [a.id]: 'Baron and the Baronettes', [b.id]: 'West' });
  });

  it('refuses to remove a division teams are in, and is for the commissioner only', async () => {
    const { a } = await league();
    await expect(saveDivisions(await commish(), { year: 2026, edits: [{ from: 'East', name: 'East' }] })).rejects.toMatchObject({
      status: 400,
      message: 'Teams are still in West. Move them to another division first.',
    });
    const manager: Viewer = { id: (await makeManager(a.id)).id, role: 'OWNER', teamId: a.id, isPrimaryManager: true };
    await expect(saveDivisions(manager, { year: 2026, edits: [] })).rejects.toMatchObject({ status: 403 });
  });
});

describe('saveStandings with divisions', () => {
  it("needs every team in one of the season's divisions", async () => {
    const { a, b } = await league();
    await saveDivisions(await commish(), {
      year: 2027,
      edits: [
        { from: 'East', name: 'East' },
        { from: 'West', name: 'West' },
      ],
    });
    await expect(saveStandings(await commish(), { year: 2027, rows: [row(a, 1, 'East'), row(b, 2, 'North')] })).rejects.toMatchObject({
      status: 400,
      message: 'Choose one of the 2027 divisions for Bravo.',
    });
    await saveStandings(await commish(), { year: 2027, rows: [row(a, 1, 'East'), row(b, 2, 'West')] });
    expect(await prisma.seasonStanding.count({ where: { year: 2027 } })).toBe(2);
  });
});
