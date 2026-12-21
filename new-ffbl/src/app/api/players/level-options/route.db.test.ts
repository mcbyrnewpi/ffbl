import { beforeEach, describe, expect, it, vi } from 'vitest';
import { unauthorized } from '@/server/http';
import { makePlayer, makeProspect } from '@/server/test/factories';
import { GET } from './route';

const signedIn = vi.hoisted(() => ({ value: true }));
vi.mock('@/server/auth', () => ({
  requireSession: async () => {
    if (!signedIn.value) throw unauthorized();
    return { id: 'u1', role: 'USER', teamId: null, isPrimaryManager: false };
  },
}));

beforeEach(() => {
  signedIn.value = true;
});

const get = async (query: string) => {
  const res = await GET(new Request(`http://localhost/api/players/level-options${query}`));
  return { status: res.status, body: await res.json() };
};

describe('GET /api/players/level-options', () => {
  it('lists each level for each player, with the reason a level is refused', async () => {
    const prospect = (await makeProspect()).id;
    const unlinked = (await makePlayer()).id;

    const { status, body } = await get(`?ids=${prospect},${unlinked}`);

    expect(status).toBe(200);
    expect(body.options[prospect].map((o: { ok: boolean }) => o.ok)).toEqual([true, true, true, true]);
    expect(body.options[unlinked][0]).toEqual({ level: 'MLB', ok: true });
    expect(body.options[unlinked][1]).toEqual({ level: 'AAA', ok: false, reason: expect.stringMatching(/Link the player first/) });
  });

  it('leaves out ids that are not players', async () => {
    const { body } = await get('?ids=nope');
    expect(body.options).toEqual({});
  });

  it('needs at least one id, and no more than 100', async () => {
    expect((await get('')).status).toBe(400);
    expect((await get(`?ids=${Array.from({ length: 101 }, (_, i) => `p${i}`).join(',')}`)).status).toBe(400);
  });

  it('needs a signed-in user', async () => {
    signedIn.value = false;
    expect((await get('?ids=x')).status).toBe(401);
  });
});
