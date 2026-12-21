import { beforeEach, expect, it } from 'vitest';
import { makeLeagueSettings, makeManager, makePlayer, makeTeam } from '@/server/test/factories';
import { proposeTrade, type Actor } from '@/server/trades/engine';
import { GET } from './route';

let A: Actor, B: Actor, playerId: string;

beforeEach(async () => {
  await makeLeagueSettings();
  const actor = async () => {
    const team = await makeTeam();
    return { teamId: team.id, userId: (await makeManager(team.id)).id };
  };
  A = await actor();
  B = await actor();
  playerId = (await makePlayer({ teamId: A.teamId })).id;
});

const offer = (now?: Date) =>
  proposeTrade(A, { initiatingTeamId: A.teamId, assets: [{ fromTeamId: A.teamId, toTeamId: B.teamId, playerId }], expiresInDays: 1 }, now);

async function locked(query = '') {
  const res = await GET(new Request(`http://localhost/api/rosters/x${query}`), { params: Promise.resolve({ teamId: A.teamId }) });
  const roster: { players: { id: string; isTradeLocked: boolean }[] } = await res.json();
  return roster.players.find((p) => p.id === playerId)?.isTradeLocked;
}

it('reports locks from the live trades, so an expired offer no longer locks', async () => {
  expect(await locked()).toBe(false);
  await offer(new Date(Date.now() - 3 * 24 * 60 * 60 * 1000));
  expect(await locked()).toBe(false);
  await offer();
  expect(await locked()).toBe(true);
});

it('ignores the trade being countered', async () => {
  const trade = await offer();
  expect(await locked(`?exceptTrade=${trade.id}`)).toBe(false);
});
