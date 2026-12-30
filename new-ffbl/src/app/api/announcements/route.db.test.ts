import { beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '@/lib/prisma';
import { makeTeam, makeUser } from '@/server/test/factories';

// The commissioner is signed in; Resend accepts everything and remembers who it was sent to.
let userId = '';
vi.mock('next-auth', () => ({ getServerSession: async () => ({ user: { id: userId, role: 'COMMISH', name: 'Boss' } }) }));
const sent: { to: string[] }[] = [];
vi.mock('resend', () => ({
  Resend: class {
    emails = { send: async (payload: { to: string[] }) => (sent.push(payload), { error: null }) };
    batch = { send: async () => ({ error: null }) };
  },
}));

const { POST } = await import('./route');
const post = (body: object) => POST(new Request('http://localhost/api/announcements', { method: 'POST', body: JSON.stringify(body) }));

beforeEach(async () => {
  sent.length = 0;
  process.env.RESEND_API_KEY = 're_test';
  delete process.env.TEST_EMAIL_OVERRIDE;
  userId = (await makeUser({ role: 'COMMISH', email: 'boss@x.test' })).id;
});

describe('POST /api/announcements', () => {
  it('emails the league when asked, and says how many it reached', async () => {
    const team = await makeTeam();
    await makeUser({ email: 'gm@x.test', teamId: team.id });
    const res = await post({ title: 'Dues', content: 'Pay up', sendEmail: true });
    expect(res.status).toBe(201);
    expect((await res.json()).email).toMatchObject({ sent: 2, failed: 0 });
    expect(sent.map((s) => s.to)).toEqual([['boss@x.test', 'gm@x.test']]);
  });

  it('posts without email when not asked', async () => {
    const res = await post({ title: 'Quiet', content: 'No email', sendEmail: false });
    expect((await res.json()).email).toBeNull();
    expect(sent).toEqual([]);
    expect(await prisma.announcement.count()).toBe(1);
  });
});
