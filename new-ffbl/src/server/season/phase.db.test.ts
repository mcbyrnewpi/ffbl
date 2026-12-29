import { describe, expect, it } from 'vitest';
import { prisma } from '@/lib/prisma';
import type { Viewer } from '@/server/auth';
import { makeLeagueSettings, makeManager, makePick, makePlayer, makeSeason, makeTeam, makeUser } from '@/server/test/factories';
import { endSeason, endSeasonChecklist, loadComplianceReport, startCompliance, startSeason, startSeasonChecklist } from './phase';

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

async function draftDone() {
  await makeSeason(2027, { phase: 'POST_COMPLIANCE' });
  await makeLeagueSettings({ activeSeason: 2027, isDraftOpen: true, enforceRosterLimits: false, mlbLimit: 1, draftRounds: 1 });
  const a = await makeTeam({ name: 'Bridge Four' });
  const b = await makeTeam({ name: 'Bullet Club' });
  const used = await makePlayer({ teamId: a.id, level: null }); // drafted, not placed
  await makePick(a.id, { pickNumber: 1, playerId: used.id });
  await makePick(b.id, { pickNumber: 2, forfeitedAt: new Date(), forfeitReason: 'Late' });
  await makePlayer({ teamId: a.id, level: 'MLB' });
  await makePlayer({ teamId: a.id, level: 'MLB' });
  return { a, b };
}

describe('startSeasonChecklist', () => {
  it('says the draft is done, who is waiting to be placed, and who would be over a limit', async () => {
    const { a } = await draftDone();
    expect(await startSeasonChecklist()).toEqual({
      draft: { kind: 'complete' },
      awaitingPlacement: [{ teamName: 'Bridge Four', count: 1 }],
      overLimit: [{ teamId: a.id, teamName: 'Bridge Four', problems: ['MLB is over its limit (2/1).'] }],
    });
  });

  it('counts the picks left while the draft is still going', async () => {
    const { b } = await draftDone();
    await makePick(b.id, { pickNumber: 3, round: 2 });
    expect((await startSeasonChecklist()).draft).toEqual({ kind: 'open', picksLeft: 1 });
  });
});

describe('startSeason', () => {
  it('starts the season, closes the draft, turns limits on, and says both in one League Wire entry', async () => {
    const { a } = await draftDone();
    const viewer = await commish();
    const now = new Date('2027-03-20T16:00:00Z');
    const overLimit = await startSeason(viewer, { turnLimitsOn: true }, now);

    expect(overLimit.map((t) => t.teamId)).toEqual([a.id]);
    expect(await prisma.season.findUniqueOrThrow({ where: { year: 2027 } })).toMatchObject({ phase: 'REGULAR_SEASON', startedAt: now });
    expect(await prisma.leagueSettings.findUniqueOrThrow({ where: { id: 1 } })).toMatchObject({ isDraftOpen: false, enforceRosterLimits: true });
    const entries = await prisma.transaction.findMany({ where: { type: 'SEASON' } });
    expect(entries.map((e) => e.details)).toEqual(['The 2027 season has started. Roster limits are now enforced.']);
  });

  it('can leave limits as they are', async () => {
    await draftDone();
    expect(await startSeason(await commish(), { turnLimitsOn: false })).toEqual([]);
    expect((await prisma.leagueSettings.findUniqueOrThrow({ where: { id: 1 } })).enforceRosterLimits).toBe(false);
    expect((await prisma.transaction.findFirstOrThrow({ where: { type: 'SEASON' } })).details).toBe('The 2027 season has started.');
  });

  it('comes only after compliance, and only from the commissioner', async () => {
    const { a } = await draftDone();
    await expect(startSeason(await manager(a.id), { turnLimitsOn: true })).rejects.toMatchObject({ status: 403 });
    await prisma.season.update({ where: { year: 2027 }, data: { phase: 'OFFSEASON' } });
    await expect(startSeason(await commish(), { turnLimitsOn: true })).rejects.toMatchObject({ status: 409, message: 'Start compliance first.' });
  });
});

async function seasonOn() {
  await makeSeason(2027, { phase: 'REGULAR_SEASON', ffblChampion: 'Bridge Four' });
  await makeSeason(2028);
  await makeLeagueSettings({ activeSeason: 2027, enforceRosterLimits: true, draftRounds: 1, futureDraftYears: 1 });
  const a = await makeTeam({ name: 'Bridge Four' });
  const b = await makeTeam({ name: 'Bullet Club' });
  await prisma.seasonStanding.create({ data: { year: 2027, teamId: a.id, teamName: a.name, regularSeasonRank: 1, wins: 90, losses: 72 } });
  return { a, b };
}

describe('endSeasonChecklist', () => {
  it('checks the champion and the final standings, and names the years ahead', async () => {
    const { a, b } = await seasonOn();
    // A season rank alone isn't a final standing (RH11).
    await prisma.seasonStanding.create({ data: { year: 2027, teamId: b.id, teamName: b.name, regularSeasonRank: 2, wins: 80, losses: 82 } });
    expect(await endSeasonChecklist()).toMatchObject({ standingsEntered: 0 });
    await prisma.seasonStanding.update({ where: { year_teamId: { year: 2027, teamId: a.id } }, data: { finalRank: 1 } });
    expect(await endSeasonChecklist()).toEqual({ year: 2027, nextYear: 2028, champion: 'Bridge Four', standingsEntered: 1, teams: 2, pickYears: [2028, 2029] });
  });

  it('treats a TBD champion as missing', async () => {
    await seasonOn();
    await prisma.season.update({ where: { year: 2027 }, data: { ffblChampion: 'TBD' } });
    expect((await endSeasonChecklist()).champion).toBeNull();
  });
});

describe('endSeason', () => {
  it("ends the season, rolls to next year's offseason, creates future picks, and turns limits off, in one wire entry", async () => {
    const { a } = await seasonOn();
    const now = new Date('2027-10-05T16:00:00Z');
    await endSeason(await commish(), { turnLimitsOff: true }, now);

    expect(await prisma.season.findUniqueOrThrow({ where: { year: 2027 } })).toMatchObject({ phase: 'REGULAR_SEASON', endedAt: now });
    expect(await prisma.season.findUniqueOrThrow({ where: { year: 2028 } })).toMatchObject({ phase: 'OFFSEASON' });
    expect(await prisma.leagueSettings.findUniqueOrThrow({ where: { id: 1 } })).toMatchObject({ activeSeason: 2028, enforceRosterLimits: false });
    expect(await prisma.draftPick.count({ where: { originalOwnerId: a.id } })).toBe(2); // 2028 and 2029, one round each
    const entries = await prisma.transaction.findMany({ where: { type: 'SEASON' } });
    expect(entries.map((e) => e.details)).toEqual(['The 2027 season has ended, and the offseason has started. Roster limits are off.']);
  });

  it('comes only in the regular season', async () => {
    await seasonOn();
    await prisma.season.update({ where: { year: 2027 }, data: { phase: 'POST_COMPLIANCE' } });
    await expect(endSeason(await commish(), { turnLimitsOff: true })).rejects.toMatchObject({ status: 409, message: 'Start the season first.' });
  });
});
