import { describe, expect, it } from 'vitest';
import { prisma } from '@/lib/prisma';
import type { Viewer } from '@/server/auth';
import { makeLeagueSettings, makeManager, makePlayer, makeSeason, makeTeam, makeUser } from '@/server/test/factories';
import { loadComplianceReport, overCapRecipients, startCompliance } from './phase';

const commish = async (): Promise<Viewer> => ({ id: (await makeUser({ role: 'COMMISH' })).id, role: 'COMMISH', teamId: null, isPrimaryManager: false });
const manager = async (teamId: string): Promise<Viewer> => ({ id: (await makeManager(teamId)).id, role: 'OWNER', teamId, isPrimaryManager: true });

async function league(cap = 2) {
  await makeSeason(2027);
  await makeLeagueSettings({ activeSeason: 2027, offseasonRosterCap: cap });
  const over = await makeTeam({ name: 'Bridge Four' });
  const fine = await makeTeam({ name: 'Bullet Club' });
  for (let i = 0; i < 3; i++) await makePlayer({ teamId: over.id });
  await makePlayer({ teamId: over.id, level: null, status: 'RETIRED', firstName: 'Jayson', lastName: 'Werth' });
  await makePlayer({ teamId: fine.id });
  return { over, fine };
}

describe('loadComplianceReport', () => {
  it('checks every team against the cap from settings', async () => {
    const { over } = await league();
    const report = await loadComplianceReport();
    expect(report.cap).toBe(2);
    expect(report.rows[0]).toMatchObject({ teamId: over.id, count: 3, over: 1, retiredRostered: ['Jayson Werth'] });
    expect(report.rows[1]).toMatchObject({ teamName: 'Bullet Club', count: 1, over: 0 });
  });
});

describe('startCompliance', () => {
  it('closes adds, dates it, and puts it on the League Wire', async () => {
    await league();
    const viewer = await commish();
    const now = new Date('2027-02-01T17:00:00Z');
    await startCompliance(viewer, now);

    expect(await prisma.season.findUniqueOrThrow({ where: { year: 2027 } })).toMatchObject({ phase: 'POST_COMPLIANCE', complianceDate: now });
    const [entry] = await prisma.transaction.findMany({ where: { type: 'SEASON' } });
    expect(entry).toMatchObject({ teamId: null, playerId: null, actorUserId: viewer.id });
    expect(entry.details).toBe('2027 compliance started. Adds are closed until the season starts; drops, trades, and level moves still work.');
  });

  it('is for the commissioner only', async () => {
    const { fine } = await league();
    await expect(startCompliance(await manager(fine.id))).rejects.toMatchObject({ status: 403 });
  });

  it('only runs from the offseason', async () => {
    await league();
    await prisma.season.update({ where: { year: 2027 }, data: { phase: 'POST_COMPLIANCE' } });
    await expect(startCompliance(await commish())).rejects.toMatchObject({ status: 409, message: 'Compliance has already started for 2027.' });
  });

  it('needs an active season', async () => {
    await makeLeagueSettings({});
    await expect(startCompliance(await commish())).rejects.toMatchObject({ status: 400 });
  });
});

describe('overCapRecipients', () => {
  it("reaches every manager of each team over the cap, and no one else's", async () => {
    const { over, fine } = await league();
    const primary = await makeManager(over.id);
    const co = await makeManager(over.id, { isPrimaryManager: false });
    await makeManager(over.id, { email: null });
    await makeManager(fine.id);

    const [team, ...rest] = await overCapRecipients();
    expect(rest).toEqual([]);
    expect(team).toMatchObject({ teamName: 'Bridge Four', count: 3, cap: 2 });
    expect(team.emails.sort()).toEqual([primary.email, co.email].sort());
  });
});
