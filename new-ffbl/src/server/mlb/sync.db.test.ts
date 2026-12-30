import { afterEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '@/lib/prisma';
import { makePlayer, makeTeam, makeUser } from '@/server/test/factories';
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
    const stays = await makePlayer({ mlbId: 1, teamId: team.id, level: 'AA', status: 'NA' });
    const quits = await makePlayer({ mlbId: 2, teamId: team.id, level: 'MLB', status: 'ACTIVE' });
    const returns = await makePlayer({ mlbId: 3, teamId: team.id, level: null, status: 'RETIRED' });
    mlb([
      { id: 1, birthDate: '2003-04-05', active: true, lastPlayedDate: '2026-09-01' },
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
});
