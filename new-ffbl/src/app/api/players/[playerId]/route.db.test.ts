import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '@/lib/prisma';
import { makeLeagueSettings, makeManager, makePlayer, makeProspect, makeTeam } from '@/server/test/factories';
import { declineTrade, proposeTrade, type Actor } from '@/server/trades/engine';
import { PATCH } from './route';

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
});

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
    // The roster menus show `message`; newer screens show `error`.
    expect(res.body.message).toMatch(/Player Promised is already in one of your pending trades/);
    expect(res.body.error).toBe(res.body.message);
    expect(await prisma.player.findUniqueOrThrow({ where: { id: promised } })).toEqual(before);
    expect(await prisma.transaction.count()).toBe(0);
  });

  it('refuses a corresponding-move player too', async () => {
    await offer();
    expect((await patch(moving, { teamId: null })).status).toBe(409);
  });

  it('still allows linking an MLB profile, which does not move him', async () => {
    await offer();
    const res = await patch(moving, { mlbId: 123, mlbRawData: { currentAge: 25 } });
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
