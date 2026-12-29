import { beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '@/lib/prisma';
import { makeLeagueSettings, makeSeason, makeUser } from '@/server/test/factories';
import { GET, PATCH } from './route';

const session = vi.hoisted(() => ({ user: null as { id: string; role: string } | null }));
vi.mock('next-auth', () => ({ getServerSession: async () => (session.user ? { user: session.user } : null) }));

const patch = (body: object) => PATCH(new Request('http://localhost/api/settings', { method: 'PATCH', body: JSON.stringify(body) }));

beforeEach(async () => {
  session.user = { id: (await makeUser({ role: 'COMMISH' })).id, role: 'COMMISH' };
});

describe('/api/settings with an active season', () => {
  beforeEach(async () => {
    await makeSeason(2027);
    await makeLeagueSettings({ activeSeason: 2027, currentSeason: 2026 });
  });

  it('reports league state, not the old columns', async () => {
    const body = await (await GET()).json();
    expect(body).toMatchObject({ activeSeason: 2027, phase: 'OFFSEASON', draftYear: 2027, standingsYear: 2026 });
    expect(body).not.toHaveProperty('currentSeason');
  });

  it('saves the Final standings tier sizes, within 0 to 32', async () => {
    expect((await patch({ playoffTeams: 4, consolationTeams: 8 })).status).toBe(200);
    expect(await prisma.leagueSettings.findUniqueOrThrow({ where: { id: 1 } })).toMatchObject({ playoffTeams: 4, consolationTeams: 8 });
    expect((await patch({ playoffTeams: 40 })).status).toBe(400);
  });

  it('stores the trade deadline on the active season', async () => {
    expect((await patch({ tradeDeadline: '2027-08-01T00:00:00.000Z' })).status).toBe(200);
    expect((await prisma.season.findUniqueOrThrow({ where: { year: 2027 } })).tradeDeadline).toEqual(new Date('2027-08-01T00:00:00Z'));
    expect((await prisma.leagueSettings.findUniqueOrThrow({ where: { id: 1 } })).tradeDeadline).toBeNull();
    expect((await (await GET()).json()).tradeDeadline).toBe('2027-08-01T00:00:00.000Z');
  });

  it('leaves moving to another season to End season', async () => {
    const res = await patch({ activeSeason: 2028 });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe('End season in League status moves the league to the next year.');
    expect((await prisma.leagueSettings.findUniqueOrThrow({ where: { id: 1 } })).activeSeason).toBe(2027);
    expect((await patch({ activeSeason: 2027 })).status).toBe(200);
  });
});

it('sets the first active season on a new database, creating it', async () => {
  await makeLeagueSettings({ activeSeason: null });
  expect((await patch({ activeSeason: 2027 })).status).toBe(200);
  expect((await prisma.leagueSettings.findUniqueOrThrow({ where: { id: 1 } })).activeSeason).toBe(2027);
  expect(await prisma.season.findUnique({ where: { year: 2027 } })).not.toBeNull();
});

it('is commissioner only', async () => {
  await makeLeagueSettings();
  session.user = { id: (await makeUser()).id, role: 'OWNER' };
  expect((await patch({ enforceRosterLimits: false })).status).toBe(401);
});
