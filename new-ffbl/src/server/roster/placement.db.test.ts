import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '@/lib/prisma';
import { makeLeagueSettings, makeManager, makePlayer, makeProspect, makeTeam, makeUser } from '@/server/test/factories';
import { HttpError } from '@/server/http';
import { loadUnplaced, placePlayers } from './placement';

const NOW = new Date('2027-07-20T16:00:00Z');
let team: string;
let other: string;
let userId: string;
const manager = (teamId = team) => ({ id: userId, role: 'OWNER' as const, teamId, isPrimaryManager: false });
const refusal = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: unknown) => (e instanceof HttpError ? { status: e.status, message: e.message } : Promise.reject(e)),
  );
const levelOf = async (id: string) => (await prisma.player.findUniqueOrThrow({ where: { id } })).level;

beforeEach(async () => {
  await makeLeagueSettings({ enforceRosterLimits: false, aaLimit: 1 });
  team = (await makeTeam({ name: 'Bridge Four' })).id;
  other = (await makeTeam({ name: 'Bullet Club' })).id;
  userId = (await makeManager(team, { isPrimaryManager: false })).id;
});

const draftee = (data: Parameters<typeof makeProspect>[0] = {}) => makeProspect({ teamId: team, level: null, ...data });

describe('placePlayers', () => {
  it('places some players now and leaves the rest, logging each as a placement', async () => {
    const [a, b] = await Promise.all([draftee(), draftee()]);
    await placePlayers(manager(), team, [{ playerId: a.id, level: 'AA' }], NOW);

    expect(await levelOf(a.id)).toBe('AA');
    expect(await levelOf(b.id)).toBeNull();
    expect(await prisma.transaction.findFirstOrThrow({ where: { playerId: a.id } })).toMatchObject({
      type: 'PLACE',
      teamId: team,
      actorUserId: userId,
      fromLevel: null,
      toLevel: 'AA',
      details: 'Placed at AA',
    });
  });

  it('places a batch together', async () => {
    const [a, b] = await Promise.all([draftee(), draftee()]);
    await placePlayers(
      manager(),
      team,
      [
        { playerId: a.id, level: 'A' },
        { playerId: b.id, level: 'MLB' },
      ],
      NOW,
    );
    expect([await levelOf(a.id), await levelOf(b.id)]).toEqual(['A', 'MLB']);
  });

  it("refuses another team's players, but lets the commissioner place anyone's", async () => {
    const theirs = await makeProspect({ teamId: other, level: null });
    expect(await refusal(placePlayers(manager(), other, [{ playerId: theirs.id, level: 'A' }], NOW))).toEqual({
      status: 403,
      message: "You can only place your own team's players.",
    });
    const commish = { id: (await makeUser({ role: 'COMMISH' })).id, role: 'COMMISH' as const, teamId: null, isPrimaryManager: false };
    await placePlayers(commish, other, [{ playerId: theirs.id, level: 'A' }], NOW);
    expect(await levelOf(theirs.id)).toBe('A');
  });

  it('refuses a player on another team, or one already placed, and changes nothing', async () => {
    const mine = await draftee();
    const theirs = await makeProspect({ teamId: other, level: null, firstName: 'Their', lastName: 'Guy' });
    expect(
      await refusal(
        placePlayers(
          manager(),
          team,
          [
            { playerId: mine.id, level: 'A' },
            { playerId: theirs.id, level: 'A' },
          ],
          NOW,
        ),
      ),
    ).toEqual({
      status: 409,
      message: "Their Guy isn't on this team.",
    });
    expect(await levelOf(mine.id)).toBeNull();

    const placed = await makeProspect({ teamId: team, level: 'AA', firstName: 'Placed', lastName: 'Already' });
    expect(await refusal(placePlayers(manager(), team, [{ playerId: placed.id, level: 'A' }], NOW))).toEqual({
      status: 409,
      message: 'Placed Already has already been placed.',
    });
  });

  it('refuses a level he is not eligible for, with the reason', async () => {
    const unlinked = await makePlayer({ teamId: team, level: null, firstName: 'No', lastName: 'Link' });
    expect(await refusal(placePlayers(manager(), team, [{ playerId: unlinked.id, level: 'A' }], NOW))).toEqual({
      status: 400,
      message: "No Link can't be placed at A: Not linked to an MLB profile, so eligibility cannot be checked. Link the player first.",
    });
  });

  it('allows going over a level while limits are off', async () => {
    await makeProspect({ teamId: team, level: 'AA' });
    const d = await draftee();
    await placePlayers(manager(), team, [{ playerId: d.id, level: 'AA' }], NOW);
    expect(await levelOf(d.id)).toBe('AA');
  });

  it('refuses going over a level while limits are on, counting the whole batch', async () => {
    await makeLeagueSettings({ enforceRosterLimits: true, aaLimit: 1 });
    const [a, b] = await Promise.all([draftee(), draftee()]);
    expect(
      await refusal(
        placePlayers(
          manager(),
          team,
          [
            { playerId: a.id, level: 'AA' },
            { playerId: b.id, level: 'AA' },
          ],
          NOW,
        ),
      ),
    ).toEqual({
      status: 400,
      message: 'AA would be over its limit (2/1).',
    });
    expect(await levelOf(a.id)).toBeNull();
  });

  it('needs at least one player, each once', async () => {
    const d = await draftee();
    expect(await refusal(placePlayers(manager(), team, [], NOW))).toMatchObject({ status: 400 });
    expect(
      await refusal(
        placePlayers(
          manager(),
          team,
          [
            { playerId: d.id, level: 'A' },
            { playerId: d.id, level: 'AA' },
          ],
          NOW,
        ),
      ),
    ).toMatchObject({ status: 400 });
  });
});

describe('loadUnplaced', () => {
  it("lists the team's active players with no level, each with his level options and the team's counts", async () => {
    const d = await draftee({ firstName: 'New', lastName: 'Kid' });
    await makePlayer({ teamId: team, level: null, status: 'IL' }); // on a list: not waiting for a level
    await makeProspect({ teamId: team, level: 'AA' });

    const view = await loadUnplaced(team, NOW);

    expect(view.players).toEqual([
      expect.objectContaining({
        row: expect.objectContaining({ kind: 'PLAYER', id: d.id, name: 'New Kid', level: null }),
        options: [
          { level: 'MLB', ok: true },
          { level: 'AAA', ok: true },
          { level: 'AA', ok: true },
          { level: 'A', ok: true },
        ],
      }),
    ]);
    expect(view.counts.AA).toBe(1);
    expect(view.limits).toMatchObject({ AA: 1, enforced: false });
  });
});
