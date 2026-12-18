// Smoke test for the DB test setup itself: the schema is built, factories work, and
// every test starts from empty tables.
import { describe, expect, it } from 'vitest';
import { prisma } from '@/lib/prisma';
import { makeLeagueSettings, makeManager, makePick, makePlayer, makeTeam } from './factories';

describe('test database', () => {
  it('builds a team with a manager, a player and a pick', async () => {
    const team = await makeTeam({ name: 'Bridge Four' });
    await makeManager(team.id, { name: 'Matt' });
    await makePlayer({ teamId: team.id, lastName: 'Crawford', level: 'AAA' });
    await makePick(team.id, { round: 2 });
    const settings = await makeLeagueSettings({ aaaLimit: 6 });

    const saved = await prisma.team.findUniqueOrThrow({
      where: { id: team.id },
      include: { managers: true, players: true, currentPicks: true },
    });
    expect(saved.managers).toHaveLength(1);
    expect(saved.managers[0].isPrimaryManager).toBe(true);
    expect(saved.players[0]).toMatchObject({ lastName: 'Crawford', level: 'AAA', status: 'ACTIVE' });
    expect(saved.currentPicks[0]).toMatchObject({ year: 2027, round: 2 });
    expect(settings.aaaLimit).toBe(6);
  });

  it('starts each test from empty tables', async () => {
    expect(await prisma.team.count()).toBe(0);
    expect(await prisma.player.count()).toBe(0);
    expect(await prisma.leagueSettings.count()).toBe(0);
  });
});
