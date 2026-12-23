import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '@/lib/prisma';
import { makeLeagueSettings, makeManager, makePlayer, makeProspect, makeTeam, makeUser } from '@/server/test/factories';
import { declineTrade, proposeTrade, type Actor } from '@/server/trades/engine';
import { levelOptions } from '@/server/roster/eligibility';
import { eligibilityFactsFromPlayer } from '@/server/roster/stats';
import { unauthorized } from '@/server/http';
import { PATCH } from './route';

// Who is signed in: Team A's manager unless a test says otherwise (null: signed out).
type TestViewer = { id: string; role: 'OWNER' | 'COMMISH'; teamId: string | null; isPrimaryManager: boolean };
const session = vi.hoisted(() => ({ viewer: null as TestViewer | null }));
vi.mock('@/server/auth', () => ({
  requireSession: async () => {
    if (!session.viewer) throw unauthorized();
    return session.viewer;
  },
}));
// A real user, since the log records who made each move (DB1).
const signInAs = async (teamId: string | null, role: TestViewer['role'] = 'OWNER', isPrimaryManager = true) => {
  const user = await makeUser({ teamId, role, isPrimaryManager });
  session.viewer = { id: user.id, role, teamId, isPrimaryManager };
};

let A: Actor, B: Actor, promised: string, moving: string;

beforeEach(async () => {
  await makeLeagueSettings();
  const actor = async (name: string) => {
    const team = await makeTeam({ name });
    return { teamId: team.id, userId: (await makeManager(team.id)).id };
  };
  A = await actor('Bridge Four');
  B = await actor('Bullet Club');
  promised = (await makeProspect({ teamId: A.teamId, lastName: 'Promised' })).id;
  moving = (await makePlayer({ teamId: A.teamId, lastName: 'Moving' })).id;
  await signInAs(A.teamId);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** The MLB Stats API answers with these people (or fails, given a status). Never the real one. */
const mlbReturns = (people: object[], status = 200) => {
  const fetchMock = vi.fn(async () => new Response(JSON.stringify({ people }), { status }));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
};
/** A 30-year-old MLB regular, as the Stats API describes him with career stats. */
const veteran = {
  id: 123,
  // The name of the test player `moving`, so linking him passes the name check.
  firstName: 'Player',
  lastName: 'Moving',
  fullName: 'Player Moving',
  birthDate: `${new Date().getUTCFullYear() - 30}-01-01`,
  currentTeam: { id: 136, name: 'Seattle Mariners' },
  stats: [{ type: { displayName: 'career' }, group: { displayName: 'hitting' }, splits: [{ stat: { atBats: 2615, gamesPlayed: 700 } }] }],
};

const patch = async (playerId: string, body: object) => {
  const req = new Request('http://localhost/api/players/x', { method: 'PATCH', body: JSON.stringify(body) });
  const res = await PATCH(req, { params: Promise.resolve({ playerId }) });
  return { status: res.status, body: await res.json() };
};
const offer = (now?: Date) =>
  proposeTrade(
    A,
    {
      initiatingTeamId: A.teamId,
      assets: [{ fromTeamId: A.teamId, toTeamId: B.teamId, playerId: promised }],
      correspondingMoves: { drops: [moving], levelChanges: [], statusChanges: [] },
      expiresInDays: 1,
    },
    now,
  );

describe('PATCH /api/players/[playerId] and pending trades (T7)', () => {
  it.each([{ teamId: null }, { level: 'AAA' }, { status: 'IL' }])('refuses %o for a player in a pending trade', async (change) => {
    await offer();
    const before = await prisma.player.findUniqueOrThrow({ where: { id: promised } });

    const res = await patch(promised, change);

    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/Player Promised is already in one of your proposed trades/);
    expect(await prisma.player.findUniqueOrThrow({ where: { id: promised } })).toEqual(before);
    expect(await prisma.transaction.count()).toBe(0);
  });

  it('refuses a corresponding-move player too', async () => {
    await offer();
    expect((await patch(moving, { teamId: null })).status).toBe(409);
  });

  it('still allows linking an MLB profile, which does not move him', async () => {
    await offer();
    mlbReturns([veteran]);
    const res = await patch(moving, { mlbId: 123 });
    expect(res.status).toBe(200);
    expect(res.body.mlbId).toBe(123);
  });

  it('allows the move once the offer is withdrawn', async () => {
    const trade = await offer();
    await declineTrade(A, { tradeId: trade.id });
    expect((await patch(promised, { level: 'AAA' })).status).toBe(200);
  });

  it('allows the move once the offer has expired, though the lock flag is still set', async () => {
    const past = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);
    await offer(past);
    expect((await prisma.player.findUniqueOrThrow({ where: { id: promised } })).isTradeLocked).toBe(true);
    expect((await patch(promised, { teamId: null })).status).toBe(200);
  });
});

describe('PATCH /api/players/[playerId] and levels (R5)', () => {
  const typesFor = async (playerId: string) => (await prisma.transaction.findMany({ where: { playerId } })).map((t) => t.type);

  it('refuses to activate a player who has no level, and changes nothing', async () => {
    const { id } = await makeProspect({ teamId: A.teamId, level: null, status: 'NA' });
    const res = await patch(id, { status: 'ACTIVE' });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/Choose a level/);
    expect(await prisma.player.findUniqueOrThrow({ where: { id } })).toMatchObject({ level: null, status: 'NA' });
    expect(await typesFor(id)).toEqual([]);
  });

  it('activates him at the level chosen, recorded as an activation and not a demotion', async () => {
    const { id } = await makeProspect({ teamId: A.teamId, level: null, status: 'NA' });
    const res = await patch(id, { status: 'ACTIVE', level: 'AA' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ level: 'AA', status: 'ACTIVE' });
    expect(await typesFor(id)).toEqual(['ACTIVATE_FROM_NA']);
  });

  it('records a first level as a placement, not a demotion', async () => {
    const { id } = await makeProspect({ teamId: A.teamId, level: null });
    expect((await patch(id, { level: 'A' })).status).toBe(200);
    expect(await typesFor(id)).toEqual(['PLACE']);
  });

  it('accepts exactly the levels the menus offer', async () => {
    const birthdate = new Date(Date.UTC(new Date().getUTCFullYear() - 24, 0, 1));
    const players = [
      await makeProspect(),
      await makePlayer(), // not linked to an MLB profile
      await makeProspect({ birthdate }), // too old for A, legal at AA
    ];
    for (const player of players) {
      for (const option of levelOptions(eligibilityFactsFromPlayer(player), new Date())) {
        await prisma.player.update({ where: { id: player.id }, data: { teamId: null, level: null } });
        const res = await patch(player.id, { teamId: A.teamId, level: option.level, status: 'ACTIVE' });
        expect({ level: option.level, status: res.status }).toEqual({ level: option.level, status: option.ok ? 200 : 403 });
      }
    }
  });
});

describe('PATCH /api/players/[playerId] linking an MLB profile', () => {
  it('stores the full profile from MLB, so a just-linked veteran is refused in the minors', async () => {
    const fetchMock = mlbReturns([veteran]);
    // What the search in the browser has: no career stats. It must not be trusted.
    const res = await patch(moving, { mlbId: 123, mlbRawData: { id: 123, currentTeam: veteran.currentTeam } });

    expect(res.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledWith(expect.stringMatching(/personIds=123&hydrate=.*stats\(.*career/), expect.anything());
    const player = await prisma.player.findUniqueOrThrow({ where: { id: moving } });
    expect(player).toMatchObject({ mlbId: 123, mlbRawData: veteran, birthdate: new Date(veteran.birthDate) });
    expect(levelOptions(eligibilityFactsFromPlayer(player), new Date()).filter((o) => o.ok).map((o) => o.level)).toEqual(['MLB']);
    expect((await patch(moving, { level: 'AAA' })).status).toBe(403);
  });

  it.each([
    ['MLB is failing', [], 503, 502, /couldn't reach MLB/i],
    ['MLB has no such player', [], 404, 404, /no MLB profile/i],
    ['MLB answers without the player', [], 200, 404, /no MLB profile/i],
  ])('saves nothing when %s', async (_, people, mlbStatus, status, message) => {
    mlbReturns(people, mlbStatus);
    const before = await prisma.player.findUniqueOrThrow({ where: { id: moving } });
    const res = await patch(moving, { mlbId: 123 });
    expect(res.status).toBe(status);
    expect(res.body.error).toMatch(message);
    expect(await prisma.player.findUniqueOrThrow({ where: { id: moving } })).toEqual(before);
  });

  it('refuses a profile with another name and saves nothing, pointing to the commissioner', async () => {
    mlbReturns([{ ...veteran, firstName: 'Jackson', lastName: 'Holliday', fullName: 'Jackson Holliday' }]);
    const before = await prisma.player.findUniqueOrThrow({ where: { id: moving } });
    const res = await patch(moving, { mlbId: 123 });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/Jackson Holliday, not Player Moving.*ask the commissioner/);
    expect(await prisma.player.findUniqueOrThrow({ where: { id: moving } })).toEqual(before);
  });

  it('lets the commissioner link past a name mismatch', async () => {
    await signInAs(null, 'COMMISH', false);
    mlbReturns([{ ...veteran, firstName: 'Jackson', lastName: 'Holliday', fullName: 'Jackson Holliday' }]);
    expect((await patch(moving, { mlbId: 123 })).status).toBe(200);
  });

  it('leaves changing or removing a link to the commissioner', async () => {
    const { id } = await makePlayer({ teamId: A.teamId, firstName: 'Player', lastName: 'Moving', mlbId: 456 });
    const fetchMock = mlbReturns([veteran]);
    for (const mlbId of [123, null]) {
      const res = await patch(id, { mlbId });
      expect(res.status).toBe(403);
      expect(res.body.error).toMatch(/up to the commissioner/);
    }
    expect(fetchMock).not.toHaveBeenCalled();
    expect((await prisma.player.findUniqueOrThrow({ where: { id } })).mlbId).toBe(456);

    await signInAs(null, 'COMMISH', false);
    expect((await patch(id, { mlbId: 123 })).status).toBe(200);
  });

  it('ignores profile data sent by the browser, which could fake eligibility', async () => {
    const { id } = await makePlayer({ teamId: A.teamId, mlbId: 456, mlbRawData: { ...veteran, id: 456 } });
    expect((await patch(id, { level: 'AAA', mlbRawData: { ...veteran, id: 456, stats: [] } })).status).toBe(403);
    expect((await prisma.player.findUniqueOrThrow({ where: { id } })).mlbRawData).toEqual({ ...veteran, id: 456 });
  });
});

describe('a roster move and a trade at the same moment', () => {
  it('never leaves a promised player dropped', async () => {
    for (let i = 0; i < 5; i++) {
      await prisma.player.update({ where: { id: promised }, data: { teamId: A.teamId } });
      const [trade, drop] = await Promise.allSettled([offer(), patch(promised, { teamId: null })]);
      const { teamId } = await prisma.player.findUniqueOrThrow({ where: { id: promised } });
      if (trade.status === 'fulfilled') {
        expect(teamId).toBe(A.teamId);
        await declineTrade(A, { tradeId: trade.value.id });
      } else {
        expect(teamId).toBeNull();
      }
      expect(drop.status).toBe('fulfilled');
    }
  });
});

describe('PATCH /api/players/[playerId]: the request body', () => {
  it.each([{ level: 'XYZ' }, { status: 'TRADED' }, { mlbId: 'abc' }, { mlbId: 1.5 }, { retroactiveDate: 'yesterday' }])('refuses %o with a 400, changing nothing', async (body) => {
    const before = await prisma.player.findUniqueOrThrow({ where: { id: moving } });
    expect((await patch(moving, body)).status).toBe(400);
    expect(await prisma.player.findUniqueOrThrow({ where: { id: moving } })).toEqual(before);
  });
});

describe('PATCH /api/players/[playerId]: who may change a player (S3)', () => {
  const unchanged = async (id: string) => {
    const before = await prisma.player.findUniqueOrThrow({ where: { id } });
    return async () => {
      expect(await prisma.player.findUniqueOrThrow({ where: { id } })).toEqual(before);
      expect(await prisma.transaction.count()).toBe(0);
    };
  };

  it('refuses a signed-out request and changes nothing', async () => {
    session.viewer = null;
    const check = await unchanged(moving);
    expect((await patch(moving, { teamId: null })).status).toBe(401);
    await check();
  });

  it("refuses another team's manager: no drops, moves or claims of a rival's player", async () => {
    await signInAs(B.teamId);
    const check = await unchanged(moving);
    for (const change of [{ teamId: null }, { level: 'AAA' }, { teamId: B.teamId }]) {
      const res = await patch(moving, change);
      expect(res.status).toBe(403);
      expect(res.body.error).toMatch(/your own team's players/);
    }
    await check();
  });

  it('refuses sending your own player to another team, which takes a trade', async () => {
    const check = await unchanged(moving);
    const res = await patch(moving, { teamId: B.teamId });
    expect(res.status).toBe(403);
    expect(res.body.error).toMatch(/takes a trade/);
    await check();
  });

  it("lets a co-manager drop his team's player", async () => {
    await signInAs(A.teamId, 'OWNER', false);
    expect((await patch(moving, { teamId: null })).status).toBe(200);
    expect((await prisma.player.findUniqueOrThrow({ where: { id: moving } })).teamId).toBeNull();
  });

  it('lets a manager claim a free agent onto his own team, not someone else\'s', async () => {
    const fa = (await makePlayer({ teamId: null, lastName: 'Free' })).id;
    const check = await unchanged(fa);
    expect((await patch(fa, { teamId: B.teamId, level: 'MLB', status: 'ACTIVE' })).status).toBe(403);
    await check();

    expect((await patch(fa, { teamId: A.teamId, level: 'MLB', status: 'ACTIVE' })).status).toBe(200);
    expect((await prisma.player.findUniqueOrThrow({ where: { id: fa } })).teamId).toBe(A.teamId);
  });

  it("refuses linking another team's player", async () => {
    const theirs = (await makePlayer({ teamId: B.teamId, lastName: 'Unlinked', mlbId: null })).id;
    const fetchMock = mlbReturns([veteran]);
    const res = await patch(theirs, { mlbId: 123 });
    expect(res.status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('lets the commissioner act on any team', async () => {
    await signInAs(null, 'COMMISH', false);
    expect((await patch(moving, { teamId: null })).status).toBe(200);
  });
});
