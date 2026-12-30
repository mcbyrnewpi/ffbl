import { describe, expect, it } from 'vitest';
import { prisma } from '@/lib/prisma';
import type { Viewer } from '@/server/auth';
import { makeLeagueSettings, makeManager, makePlayer, makeTeam, makeUser } from '@/server/test/factories';
import { loadOverLimitTeams, setLimitsEnforced, teamLimitProblems } from './limits';
import { teamEmails } from '@/server/email';
import { managerCounts } from './team-email';

const commish = async (): Promise<Viewer> => ({ id: (await makeUser({ role: 'COMMISH' })).id, role: 'COMMISH', teamId: null, isPrimaryManager: false });

async function league(enforceRosterLimits = false) {
  await makeLeagueSettings({ enforceRosterLimits, mlbLimit: 1, ilLimit: 1 });
  const over = await makeTeam({ name: 'Bridge Four' });
  const fine = await makeTeam({ name: 'Bullet Club' });
  await makePlayer({ teamId: over.id, level: 'MLB' });
  await makePlayer({ teamId: over.id, level: 'MLB' });
  await makePlayer({ teamId: over.id, level: 'AA', status: 'IL' });
  await makePlayer({ teamId: over.id, level: 'AA', status: 'IL' });
  await makePlayer({ teamId: over.id, level: null }); // a draftee waiting to be placed counts toward nothing
  await makePlayer({ teamId: fine.id, level: 'MLB' });
  return { over, fine };
}

describe('loadOverLimitTeams', () => {
  it('lists only teams over a limit, with every limit they are over', async () => {
    const { over } = await league();
    expect(await loadOverLimitTeams()).toEqual([{ teamId: over.id, teamName: 'Bridge Four', problems: ['MLB is over its limit (2/1).', 'IL is over its limit (2/1).'] }]);
  });
});

describe('teamLimitProblems', () => {
  it("gives a team's problems only while limits are enforced", async () => {
    const { over, fine } = await league(false);
    expect(await teamLimitProblems(over.id)).toEqual([]);
    await prisma.leagueSettings.update({ where: { id: 1 }, data: { enforceRosterLimits: true } });
    expect(await teamLimitProblems(over.id)).toHaveLength(2);
    expect(await teamLimitProblems(fine.id)).toEqual([]);
  });
});

describe('setLimitsEnforced', () => {
  it('turns limits on, puts it on the League Wire, and returns the teams over a limit', async () => {
    const { over } = await league(false);
    const viewer = await commish();
    const result = await setLimitsEnforced(viewer, true);
    expect(result.map((t) => t.teamId)).toEqual([over.id]);
    expect((await prisma.leagueSettings.findUniqueOrThrow({ where: { id: 1 } })).enforceRosterLimits).toBe(true);
    const [entry] = await prisma.transaction.findMany({ where: { type: 'SEASON' } });
    expect(entry).toMatchObject({ teamId: null, actorUserId: viewer.id, details: 'Roster limits are now enforced.' });
  });

  it('turns limits off', async () => {
    await league(true);
    expect(await setLimitsEnforced(await commish(), false)).toEqual([]);
    expect((await prisma.leagueSettings.findUniqueOrThrow({ where: { id: 1 } })).enforceRosterLimits).toBe(false);
    expect((await prisma.transaction.findFirstOrThrow({ where: { type: 'SEASON' } })).details).toBe('Roster limits are off.');
  });

  it('refuses a switch that changes nothing, and anyone but the commissioner', async () => {
    const { fine } = await league(true);
    await expect(setLimitsEnforced(await commish(), true)).rejects.toMatchObject({ status: 409, message: 'Roster limits are already on.' });
    const manager: Viewer = { id: (await makeManager(fine.id)).id, role: 'OWNER', teamId: fine.id, isPrimaryManager: true };
    await expect(setLimitsEnforced(manager, false)).rejects.toMatchObject({ status: 403 });
  });
});

describe('teamEmails', () => {
  it("reaches every manager of each team, primary and co-managers, and no one else's", async () => {
    const { over, fine } = await league();
    const primary = await makeManager(over.id);
    const co = await makeManager(over.id, { isPrimaryManager: false });
    await makeManager(over.id, { email: null });
    const other = await makeManager(fine.id);

    const emails = await teamEmails([over.id]);
    expect(emails.get(over.id)?.sort()).toEqual([primary.email, co.email].sort());
    expect(emails.has(fine.id)).toBe(false);
    expect((await teamEmails([fine.id])).get(fine.id)).toEqual([other.email]);
  });
});

describe('managerCounts', () => {
  it('counts the managers an email would reach, by team, with 0 for a team with none', async () => {
    const { over, fine } = await league();
    await makeManager(over.id);
    await makeManager(over.id, { isPrimaryManager: false });
    await makeManager(over.id, { email: null });
    expect(await managerCounts([over.id, fine.id])).toEqual({ [over.id]: 2, [fine.id]: 0 });
  });
});
