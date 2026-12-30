import { afterEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '@/lib/prisma';
import { makeTeam, makePlayer } from '@/server/test/factories';
import { forbidden, unauthorized } from '@/server/http';
import { GET, POST } from './route';

// Who is signed in: a manager by default. The route asks for a league member (PLAN S5).
let member: 'manager' | 'no-team' | 'signed-out' = 'manager';
vi.mock('@/server/auth', () => ({
  requireLeagueMember: async () => {
    if (member === 'signed-out') throw unauthorized();
    if (member === 'no-team') throw forbidden('Only league managers can do this.');
    return { id: 'u', role: 'OWNER', teamId: 't', isPrimaryManager: true };
  },
}));

afterEach(() => {
  vi.unstubAllGlobals();
  member = 'manager';
});

const add = (body: object) => POST(new Request('http://localhost/api/players', { method: 'POST', body: JSON.stringify(body) }));

describe('POST /api/players (adding a player from the MLB search)', () => {
  it('refuses visitors and users without a team, before calling MLB', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    member = 'signed-out';
    expect((await add({ mlbId: 123, firstName: 'New', lastName: 'Player' })).status).toBe(401);
    member = 'no-team';
    expect((await add({ mlbId: 123, firstName: 'New', lastName: 'Player' })).status).toBe(403);
    expect(fetch).not.toHaveBeenCalled();
    expect(await prisma.player.count()).toBe(0);
  });

  it('saves nothing when MLB is failing, rather than a player with an empty profile', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 503 })));
    const res = await add({ mlbId: 123, firstName: 'New', lastName: 'Player' });
    expect(res.status).toBe(502);
    expect((await res.json()).error).toMatch(/couldn't reach MLB/i);
    expect(await prisma.player.count()).toBe(0);
  });

  it('stores the profile MLB returns', async () => {
    const person = { id: 123, birthDate: '2000-05-01', active: true };
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ people: [person] })));
    const res = await add({ mlbId: 123, firstName: 'New', lastName: 'Player' });
    expect(res.status).toBe(201);
    expect(await prisma.player.findFirstOrThrow()).toMatchObject({ mlbId: 123, mlbRawData: person, birthdate: new Date('2000-05-01') });
  });
});

const search = (qs: string) => GET(new Request(`http://localhost/api/players?${qs}`));
const mlbSearch = (people: object[]) => vi.stubGlobal('fetch', vi.fn(async () => Response.json({ people })));

describe('GET /api/players (draft and link search)', () => {
  it('finds a local player by his full name', async () => {
    await makePlayer({ firstName: 'Gilberto', lastName: 'Jimenez' });
    await makePlayer({ firstName: 'Gilberto', lastName: 'Other' });
    const res = await (await search('name=Gilberto%20Jimenez')).json();
    expect(res.map((p: { lastName: string }) => p.lastName)).toEqual(['Jimenez']);
  });

  it('never offers an MLB result for someone already in the database', async () => {
    const team = await makeTeam();
    await makePlayer({ firstName: 'Gil', lastName: 'Jimenez', mlbId: 101 }); // our name differs, still a free agent
    await makePlayer({ firstName: 'Gilberto', lastName: 'Jimenez', mlbId: 102, teamId: team.id }); // owned
    mlbSearch([
      { id: 101, firstName: 'Gilberto', lastName: 'Jimenez' },
      { id: 102, firstName: 'Gilberto', lastName: 'Jimenez' },
      { id: 103, firstName: 'Gilberto', lastName: 'Jimenez' },
    ]);
    const res = await (await search('name=Gilberto%20Jimenez&unowned=true&searchMlb=true')).json();
    const shown = res.map((p: { mlbId: number; isExternal?: boolean }) => [p.mlbId, Boolean(p.isExternal)]);
    // 101 is ours and unowned: offered as our player, not imported again. 102 is on a team: not offered. 103 is new.
    expect(shown).toEqual([
      [101, false],
      [103, true],
    ]);
  });
});
