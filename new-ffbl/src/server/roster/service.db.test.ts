import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '@/lib/prisma';
import { makeLeagueSettings, makeManager, makePlayer, makeProspect, makeSeason, makeTeam } from '@/server/test/factories';
import { HttpError } from '@/server/http';
import { movePlayer } from './service';

const NOW = new Date('2027-05-01T16:00:00Z');
let team: string;
let userId: string;
const manager = () => ({ id: userId, role: 'OWNER' as const, teamId: team, isPrimaryManager: false });
const refusal = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: unknown) => (e instanceof HttpError ? { status: e.status, message: e.message } : Promise.reject(e)),
  );

beforeEach(async () => {
  await makeLeagueSettings({ enforceRosterLimits: true, mlbLimit: 2, aaaLimit: 1, ilLimit: 1 });
  team = (await makeTeam()).id;
  userId = (await makeManager(team, { isPrimaryManager: false })).id;
});

describe('movePlayer: roster limits (R2, counted like trades)', () => {
  it('refuses joining a full level, and names it', async () => {
    await makeProspect({ teamId: team, level: 'AAA' });
    const p = await makeProspect({ teamId: team, level: 'MLB' });
    expect(await refusal(movePlayer(manager(), { playerId: p.id, level: 'AAA' }, NOW))).toEqual({ status: 400, message: 'The AAA active roster is full (Limit: 1).' });
    expect((await prisma.player.findUniqueOrThrow({ where: { id: p.id } })).level).toBe('MLB');
  });

  it('lets a player leave a level that is already over, since it helps', async () => {
    const mlb = await Promise.all([1, 2, 3].map(() => makeProspect({ teamId: team, level: 'MLB' })));
    await movePlayer(manager(), { playerId: mlb[0].id, level: 'AA' }, NOW);
    expect((await prisma.player.findUniqueOrThrow({ where: { id: mlb[0].id } })).level).toBe('AA');
  });

  it('refuses a full list', async () => {
    await makePlayer({ teamId: team, status: 'IL' });
    const p = await makePlayer({ teamId: team });
    expect(await refusal(movePlayer(manager(), { playerId: p.id, status: 'IL' }, NOW))).toMatchObject({ status: 400, message: 'Your IL slots are full (Limit: 1).' });
  });

  it('refuses claiming a free agent onto a full level', async () => {
    await Promise.all([1, 2].map(() => makePlayer({ teamId: team, level: 'MLB' })));
    const fa = await makePlayer({ teamId: null, level: 'MLB' });
    expect(await refusal(movePlayer(manager(), { playerId: fa.id, teamId: team, level: 'MLB', status: 'ACTIVE' }, NOW))).toMatchObject({ status: 400 });
  });

  it('allows anything when limits are off', async () => {
    await makeLeagueSettings({ enforceRosterLimits: false });
    await makeProspect({ teamId: team, level: 'AAA' });
    const p = await makeProspect({ teamId: team, level: 'MLB' });
    await movePlayer(manager(), { playerId: p.id, level: 'AAA' }, NOW);
    expect((await prisma.player.findUniqueOrThrow({ where: { id: p.id } })).level).toBe('AAA');
  });
});

describe('movePlayer: the 60-day IL', () => {
  it('counts 60 days from the retroactive date, and logs it', async () => {
    const p = await makePlayer({ teamId: team });
    await movePlayer(manager(), { playerId: p.id, status: 'IL_60', retroactiveDate: '2027-04-20' }, NOW);
    const after = await prisma.player.findUniqueOrThrow({ where: { id: p.id } });
    expect(after.il60UnlockDate?.toISOString().slice(0, 10)).toBe('2027-06-19');
    expect(await prisma.transaction.findFirst({ where: { playerId: p.id } })).toMatchObject({
      type: 'PLACE_ON_IL_60',
      fromStatus: 'ACTIVE',
      toStatus: 'IL_60',
      effectiveAt: new Date('2027-04-20T16:00:00Z'), // noon ET
    });
  });

  it('allows only a drop before his date', async () => {
    const p = await makePlayer({ teamId: team, status: 'IL_60', il60UnlockDate: new Date('2027-06-01T00:00:00Z') });
    expect(await refusal(movePlayer(manager(), { playerId: p.id, status: 'ACTIVE', level: 'MLB' }, NOW))).toMatchObject({
      status: 400,
      message: expect.stringMatching(/locked on the 60-day IL/),
    });
    await movePlayer(manager(), { playerId: p.id, teamId: null }, NOW);
    expect(await prisma.player.findUniqueOrThrow({ where: { id: p.id } })).toMatchObject({ teamId: null, il60UnlockDate: null });
  });
});

describe('movePlayer: linking', () => {
  it('refuses an MLB id another player already has', async () => {
    await makePlayer({ mlbId: 777 });
    const p = await makePlayer({ teamId: team, firstName: 'Same', lastName: 'Name' });
    const fetchMock = async () => new Response(JSON.stringify({ people: [{ id: 777, firstName: 'Same', lastName: 'Name' }] }));
    const real = globalThis.fetch;
    globalThis.fetch = fetchMock as typeof fetch;
    try {
      expect(await refusal(movePlayer(manager(), { playerId: p.id, mlbId: 777 }, NOW))).toEqual({ status: 409, message: 'This MLB ID is already linked to another player.' });
    } finally {
      globalThis.fetch = real;
    }
  });
});

describe('movePlayer: the log (DB1)', () => {
  it('records who moved him and where from and to', async () => {
    const p = await makeProspect({ teamId: team, level: 'AA' });
    await movePlayer(manager(), { playerId: p.id, level: 'A' }, NOW);
    expect(await prisma.transaction.findFirstOrThrow({ where: { playerId: p.id } })).toMatchObject({
      type: 'DEMOTE',
      teamId: team,
      actorUserId: userId,
      fromTeamId: team,
      toTeamId: team,
      fromLevel: 'AA',
      toLevel: 'A',
      effectiveAt: null,
    });
  });

  it('records a drop as leaving the team', async () => {
    const p = await makePlayer({ teamId: team, level: 'MLB' });
    await movePlayer(manager(), { playerId: p.id, teamId: null }, NOW);
    expect(await prisma.transaction.findFirstOrThrow({ where: { playerId: p.id } })).toMatchObject({ type: 'DROP', fromTeamId: team, toTeamId: null });
  });

  it('records a link as its own entry', async () => {
    const p = await makePlayer({ teamId: team, firstName: 'Linus', lastName: 'Link' });
    const real = globalThis.fetch;
    globalThis.fetch = (async () => new Response(JSON.stringify({ people: [{ id: 4242, fullName: 'Linus Link', firstName: 'Linus', lastName: 'Link' }] }))) as typeof fetch;
    try {
      await movePlayer(manager(), { playerId: p.id, mlbId: 4242 }, NOW);
    } finally {
      globalThis.fetch = real;
    }
    expect(await prisma.transaction.findFirstOrThrow({ where: { playerId: p.id, type: 'LINK_MLB' } })).toMatchObject({
      actorUserId: userId,
      details: 'Linked to MLB profile Linus Link (#4242)',
    });
  });

  it("takes MLB's spelling of his name when linked (owner, 2026-12-30)", async () => {
    const p = await makePlayer({ teamId: team, firstName: 'Cam', lastName: 'Schlitter' });
    const real = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ people: [{ id: 4343, fullName: 'Cam Schlittler', firstName: 'Cameron', useName: 'Cam', lastName: 'Schlittler', useLastName: 'Schlittler' }] }))) as typeof fetch;
    try {
      // The commissioner links past the name check, as from the MLB links card.
      await movePlayer({ ...manager(), role: 'COMMISH' }, { playerId: p.id, mlbId: 4343 }, NOW);
    } finally {
      globalThis.fetch = real;
    }
    expect(await prisma.player.findUniqueOrThrow({ where: { id: p.id } })).toMatchObject({ firstName: 'Cam', lastName: 'Schlittler', searchName: 'cam schlittler' });
  });
});

describe('movePlayer: after the compliance date (5b)', () => {
  beforeEach(async () => {
    await makeSeason(2027, { phase: 'POST_COMPLIANCE' });
    await makeLeagueSettings({ activeSeason: 2027 });
  });

  it("refuses a manager's free-agent add, lets the commissioner make it, and still allows drops", async () => {
    const fa = await makeProspect({ teamId: null, level: null });
    expect(await refusal(movePlayer(manager(), { playerId: fa.id, teamId: team }, NOW))).toEqual({
      status: 403,
      message: 'Adds are closed until the season starts. Drops, trades, and level moves still work.',
    });
    const commish = { id: userId, role: 'COMMISH' as const, teamId: null, isPrimaryManager: false };
    await movePlayer(commish, { playerId: fa.id, teamId: team, level: 'AA' }, NOW);
    expect((await prisma.player.findUniqueOrThrow({ where: { id: fa.id } })).teamId).toBe(team);

    const p = await makePlayer({ teamId: team, level: 'AA' });
    await movePlayer(manager(), { playerId: p.id, teamId: null }, NOW);
    expect((await prisma.player.findUniqueOrThrow({ where: { id: p.id } })).teamId).toBeNull();
  });
});

