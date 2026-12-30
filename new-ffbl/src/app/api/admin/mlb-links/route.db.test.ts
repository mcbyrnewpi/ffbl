import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '@/lib/prisma';
import { makePlayer, makeUser } from '@/server/test/factories';

let viewer = { id: '', role: 'COMMISH' };
vi.mock('next-auth', () => ({ getServerSession: async () => ({ user: viewer }) }));

const { GET, POST, PATCH } = await import('./route');
const patch = (body: object) => PATCH(new Request('http://localhost/api/admin/mlb-links', { method: 'PATCH', body: JSON.stringify(body) }));

beforeEach(async () => {
  viewer = { id: (await makeUser({ role: 'COMMISH' })).id, role: 'COMMISH' };
});
afterEach(() => vi.unstubAllGlobals());

describe('/api/admin/mlb-links', () => {
  it('is for the commissioner only', async () => {
    viewer = { id: (await makeUser({ role: 'OWNER' })).id, role: 'OWNER' };
    expect((await GET()).status).toBe(403);
    expect((await POST()).status).toBe(403);
    expect((await patch({ playerId: 'x' })).status).toBe(403);
  });

  it('runs the matcher and says what it did', async () => {
    await makePlayer({ firstName: 'Matt', lastName: 'Olson', birthdate: new Date('1994-03-29') });
    await makePlayer({ firstName: 'Cam', lastName: 'Schlitter', birthdate: new Date('2001-02-05') });
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        Response.json({
          people:
            url.includes('/sports/1/') || url.includes('personIds') ? [{ id: 621566, fullName: 'Matt Olson', firstName: 'Matt', lastName: 'Olson', birthDate: '1994-03-29' }] : [],
        }),
      ),
    );
    const res = await POST();
    expect(res.status).toBe(200);
    expect((await res.json()).message).toBe('Linked 1 of 2 unlinked players, 1 needs a look.');
    expect((await (await GET()).json()).rows).toEqual([expect.objectContaining({ name: 'Cam Schlitter', kind: 'UNLINKED' })]);
  });

  it('says MLB was down without changing anything', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('', { status: 503 })),
    );
    const res = await POST();
    expect(res.status).toBe(502);
    expect((await res.json()).error).toMatch(/Couldn't reach MLB/);
  });

  it('keeps a flagged link, and 404s one that is no longer flagged', async () => {
    const p = await makePlayer({ mlbId: 592637 });
    await prisma.mlbLinkReview.create({ data: { playerId: p.id, kind: 'MISMATCH', mlbId: 592637, note: 'x' } });
    expect((await patch({ playerId: p.id })).status).toBe(200);
    expect(await prisma.mlbLinkReview.findUniqueOrThrow({ where: { playerId: p.id } })).toMatchObject({ kind: 'KEPT' });
    expect((await patch({ playerId: p.id })).status).toBe(404);
  });
});
