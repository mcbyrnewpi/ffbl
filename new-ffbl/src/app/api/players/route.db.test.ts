import { afterEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '@/lib/prisma';
import { POST } from './route';

afterEach(() => {
  vi.unstubAllGlobals();
});

const add = (body: object) => POST(new Request('http://localhost/api/players', { method: 'POST', body: JSON.stringify(body) }));

describe('POST /api/players (adding a player from the MLB search)', () => {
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
