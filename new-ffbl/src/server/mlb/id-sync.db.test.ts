import { afterEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '@/lib/prisma';
import { makePlayer, makeTeam } from '@/server/test/factories';
import { keepLink, loadLinkReview, matchMlbIds } from './id-sync';

const NOW = new Date('2026-12-30T12:00:00Z');
const day = (s: string) => new Date(`${s}T00:00:00Z`);

const LIST = [
  { id: 621566, fullName: 'Matt Olson', firstName: 'Matthew', useName: 'Matt', lastName: 'Olson', birthDate: '1994-03-29', primaryPosition: { abbreviation: '1B' } },
  { id: 681857, fullName: 'Reese Olson', firstName: 'Reese', lastName: 'Olson', birthDate: '1999-07-31', primaryPosition: { abbreviation: 'P' } },
  { id: 696519, fullName: 'Samy Natera Jr.', firstName: 'Samy', lastName: 'Natera', birthDate: '1999-11-05', primaryPosition: { abbreviation: 'P' } },
  { id: 514888, fullName: 'Jose Altuve', firstName: 'Jose', lastName: 'Altuve', birthDate: '1990-05-06', primaryPosition: { abbreviation: '2B' } },
  { id: 592637, fullName: 'D.J. Peterson', firstName: 'D.J.', lastName: 'Peterson', birthDate: '1991-12-31', primaryPosition: { abbreviation: '1B' } },
];

// MLB, faked: season lists answer with LIST on MLB (sport 1) only, profiles with id and birthdate.
const calls: string[] = [];
const mlb = (opts: { lists?: 'down'; profiles?: 'down' } = {}) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      calls.push(url);
      if (url.includes('/sports/')) {
        if (opts.lists === 'down') return new Response('', { status: 503 });
        return Response.json({ people: url.includes('/sports/1/') ? LIST : [] });
      }
      if (opts.profiles === 'down') return new Response('', { status: 503 });
      const ids = new URL(url).searchParams.get('personIds')!.split(',').map(Number);
      return Response.json({ people: LIST.filter((p) => ids.includes(p.id)).map((p) => ({ ...p, active: true, stats: [] })) });
    }),
  );
afterEach(() => {
  vi.unstubAllGlobals();
  calls.length = 0;
});

describe('matchMlbIds', () => {
  it('links certain matches with their profile and lists the rest for review', async () => {
    const team = await makeTeam({ name: 'Bullet Club' });
    const olson = await makePlayer({ firstName: 'Matt', lastName: 'Olson', birthdate: day('1994-03-29'), teamId: team.id });
    const altuve = await makePlayer({ firstName: 'Jose', lastName: 'Altuve', birthdate: null });
    const natera = await makePlayer({ firstName: 'Sammy', lastName: 'Natera', birthdate: day('1999-11-06'), teamId: team.id, level: 'AA' });
    const nobody = await makePlayer({ firstName: 'Cam', lastName: 'Schlitter', birthdate: day('2001-02-05') });
    mlb();

    const result = await matchMlbIds({ now: NOW, firstSeason: 2025 });
    expect(result).toEqual({ checked: 4, linked: 2, toReview: 2, mismatched: 0, profilesMissed: 0, seasons: '2025–2026' });
    // 6 levels × 2 seasons, then one profile request.
    expect(calls.filter((u) => u.includes('/sports/'))).toHaveLength(12);

    const get = (id: string) => prisma.player.findUniqueOrThrow({ where: { id } });
    // MLB's name: "Matt" is his use name, so it stays Matt Olson.
    expect(await get(olson.id)).toMatchObject({ mlbId: 621566, firstName: 'Matt', searchName: 'matt olson', mlbRawData: expect.objectContaining({ id: 621566, stats: [] }) });
    // MLB's birthdate is stored when we had none.
    expect(await get(altuve.id)).toMatchObject({ mlbId: 514888, birthdate: day('1990-05-06') });
    expect(await get(natera.id)).toMatchObject({ mlbId: null, birthdate: day('1999-11-06') });

    const rows = await loadLinkReview();
    // Rostered first.
    expect(rows.map((r) => [r.name, r.team])).toEqual([
      ['Sammy Natera', 'Bullet Club'],
      ['Cam Schlitter', null],
    ]);
    expect(rows[0]).toMatchObject({
      kind: 'UNLINKED',
      level: 'AA',
      note: 'No MLB player with this name and birthdate. Close match:',
      suggestions: [{ mlbId: 696519, why: 'a day apart' }],
    });
    expect(rows[1].note).toBe("Not in MLB's player lists since 2025.");
    expect(nobody.id).toBe(rows[1].playerId);
  });

  it('flags an existing link to someone else, and a kept one stays kept', async () => {
    const peters = await makePlayer({
      firstName: 'D.J.',
      lastName: 'Peters',
      birthdate: day('1995-12-12'),
      mlbId: 592637,
      mlbRawData: { id: 592637, firstName: 'D.J.', useName: 'D.J.', lastName: 'Peterson', useLastName: 'Peterson' },
    });
    mlb();
    expect(await matchMlbIds({ now: NOW, firstSeason: 2026 })).toMatchObject({ checked: 0, mismatched: 1 });
    expect(await loadLinkReview()).toEqual([
      expect.objectContaining({ playerId: peters.id, kind: 'MISMATCH', mlbId: 592637, note: 'That MLB profile is D.J. Peterson, not D.J. Peters.', suggestions: [] }),
    ]);

    expect(await keepLink(peters.id)).toBe(true);
    // Keeping it says he's that player: he takes MLB's name (here, from his stored profile).
    expect(await prisma.player.findUniqueOrThrow({ where: { id: peters.id } })).toMatchObject({ lastName: 'Peterson', searchName: 'dj peterson' });
    expect(await loadLinkReview()).toEqual([]);
    expect(await matchMlbIds({ now: NOW, firstSeason: 2026 })).toMatchObject({ mismatched: 0 });
    expect(await loadLinkReview()).toEqual([]);
  });

  it("doesn't link a match another player already has", async () => {
    await makePlayer({ firstName: 'Jose', lastName: 'Altuve', mlbId: 514888, birthdate: day('1990-05-06') });
    const copy = await makePlayer({ firstName: 'Jose', lastName: 'Altuve', birthdate: null });
    mlb();
    expect(await matchMlbIds({ now: NOW, firstSeason: 2026 })).toMatchObject({ linked: 0, toReview: 1 });
    expect(await loadLinkReview()).toEqual([expect.objectContaining({ playerId: copy.id, note: 'MLB #514888 (Jose Altuve) is already linked to Jose Altuve.' })]);
  });

  it('writes nothing when the lists fail, and links without a profile when only profiles fail', async () => {
    const olson = await makePlayer({ firstName: 'Matt', lastName: 'Olson', birthdate: day('1994-03-29') });
    mlb({ lists: 'down' });
    await expect(matchMlbIds({ now: NOW, firstSeason: 2026 })).rejects.toThrow('MLB Stats API unavailable');
    expect(await prisma.player.findUniqueOrThrow({ where: { id: olson.id } })).toMatchObject({ mlbId: null });

    vi.spyOn(console, 'error').mockImplementation(() => {});
    mlb({ profiles: 'down' });
    expect(await matchMlbIds({ now: NOW, firstSeason: 2026 })).toMatchObject({ linked: 1, profilesMissed: 1 });
    expect(await prisma.player.findUniqueOrThrow({ where: { id: olson.id } })).toMatchObject({ mlbId: 621566, mlbRawData: null });
  });

  it('a run replaces the last run’s review rows', async () => {
    const natera = await makePlayer({ firstName: 'Sammy', lastName: 'Natera', birthdate: day('1999-11-06') });
    mlb();
    await matchMlbIds({ now: NOW, firstSeason: 2026 });
    await prisma.player.update({ where: { id: natera.id }, data: { mlbId: 696519, birthdate: day('1999-11-05') } });
    await matchMlbIds({ now: NOW, firstSeason: 2026 });
    expect(await prisma.mlbLinkReview.count()).toBe(0);
  });
});
