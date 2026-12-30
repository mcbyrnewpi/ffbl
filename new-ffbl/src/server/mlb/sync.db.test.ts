import { afterEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '@/lib/prisma';
import { makePlayer, makeTeam, makeUser } from '@/server/test/factories';
import { nameWhere } from '@/server/players/search';
import { syncPlayers } from './sync';

const NOW = new Date('2026-12-30T12:00:00Z');
// MLB, faked: answers a people request with these people, or fails.
const mlb = (people: object[] | 'down') =>
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => (people === 'down' ? new Response('', { status: 503 }) : Response.json({ people }))),
  );
afterEach(() => vi.unstubAllGlobals());

describe('syncPlayers', () => {
  it('refreshes profiles, retires the retired and unretires a comeback, logging both', async () => {
    const team = await makeTeam();
    const boss = await makeUser({ role: 'COMMISH' });
    const stays = await makePlayer({ mlbId: 1, teamId: team.id, level: 'AA', status: 'NA', firstName: 'Stay', lastName: 'Put' });
    const quits = await makePlayer({ mlbId: 2, teamId: team.id, level: 'MLB', status: 'ACTIVE' });
    const returns = await makePlayer({ mlbId: 3, teamId: team.id, level: null, status: 'RETIRED' });
    mlb([
      { id: 1, firstName: 'Stay', lastName: 'Put', birthDate: '2003-04-05', active: true, lastPlayedDate: '2026-09-01' },
      { id: 2, status: { code: 'RM', description: 'Retired' } },
      { id: 3, active: true, lastPlayedDate: '2026-08-01' },
    ]);

    const result = await syncPlayers(boss.id, { now: NOW, pauseMs: 0 });
    expect(result).toEqual({ updated: 3, retired: 1, unretired: 1, missing: 0, failed: 0 });

    const byId = async (id: string) => prisma.player.findUniqueOrThrow({ where: { id } });
    expect(await byId(stays.id)).toMatchObject({ status: 'NA', level: 'AA', birthdate: new Date('2003-04-05') });
    expect(await byId(quits.id)).toMatchObject({ status: 'RETIRED', level: 'MLB' });
    // Back with no level: his team places him, like a draftee.
    expect(await byId(returns.id)).toMatchObject({ status: 'ACTIVE', level: null, teamId: team.id });

    const log = await prisma.transaction.findMany({ orderBy: { type: 'asc' }, select: { type: true, playerId: true, actorUserId: true, fromStatus: true, toStatus: true } });
    expect(log).toEqual([
      { type: 'RETIRE', playerId: quits.id, actorUserId: boss.id, fromStatus: 'ACTIVE', toStatus: 'RETIRED' },
      { type: 'UNRETIRE', playerId: returns.id, actorUserId: boss.id, fromStatus: 'RETIRED', toStatus: 'ACTIVE' },
    ]);
  });

  it('counts players MLB no longer knows, and a batch MLB failed, without changing them', async () => {
    const boss = await makeUser({ role: 'COMMISH' });
    await makePlayer({ mlbId: 9, status: 'ACTIVE' });
    mlb([]);
    expect(await syncPlayers(boss.id, { now: NOW, pauseMs: 0 })).toMatchObject({ updated: 0, missing: 1, failed: 0 });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    mlb('down');
    expect(await syncPlayers(boss.id, { now: NOW, pauseMs: 0 })).toMatchObject({ updated: 0, failed: 1 });
    expect(await prisma.transaction.count()).toBe(0);
  });

  it("takes MLB's name for a link that looks right, never for a wrong one", async () => {
    const boss = await makeUser({ role: 'COMMISH' });
    const garcia = await makePlayer({ mlbId: 1, firstName: 'Avisail', lastName: 'Garcia', birthdate: new Date('1991-06-12') });
    const peters = await makePlayer({ mlbId: 2, firstName: 'D.J.', lastName: 'Peters', birthdate: new Date('1995-12-12') });
    mlb([
      { id: 1, firstName: 'Avisaíl', useName: 'Avisaíl', lastName: 'García', useLastName: 'García', birthDate: '1991-06-12', active: true },
      { id: 2, firstName: 'D.J.', useName: 'D.J.', lastName: 'Peterson', useLastName: 'Peterson', birthDate: '1991-12-31', active: true },
    ]);
    await syncPlayers(boss.id, { now: NOW, pauseMs: 0 });

    const byId = async (id: string) => prisma.player.findUniqueOrThrow({ where: { id } });
    expect(await byId(garcia.id)).toMatchObject({ firstName: 'Avisaíl', lastName: 'García', searchName: 'avisail garcia' });
    // A wrong link keeps his own name, so the link check still flags it.
    expect(await byId(peters.id)).toMatchObject({ firstName: 'D.J.', lastName: 'Peters', searchName: 'dj peters', birthdate: new Date('1995-12-12') });
    expect(await prisma.player.findMany({ where: nameWhere('garcia'), select: { id: true } })).toEqual([{ id: garcia.id }]);
  });

  it("changes a free agent's status without posting it to the League Wire", async () => {
    const boss = await makeUser({ role: 'COMMISH' });
    const fa = await makePlayer({ mlbId: 5, teamId: null, level: null, status: 'ACTIVE' });
    mlb([{ id: 5, status: { code: 'RM', description: 'Retired' } }]);
    expect(await syncPlayers(boss.id, { now: NOW, pauseMs: 0 })).toMatchObject({ retired: 1 });
    expect(await prisma.player.findUniqueOrThrow({ where: { id: fa.id } })).toMatchObject({ status: 'RETIRED' });
    expect(await prisma.transaction.count()).toBe(0);
  });
});
