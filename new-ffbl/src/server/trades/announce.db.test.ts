import { beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '@/lib/prisma';
import { makeManager, makePick, makePlayer, makeTeam } from '@/server/test/factories';

// Resend and the model, faked; after() collects its callbacks instead of running them.
const sent: { subject: string; to: string[] }[] = [];
vi.mock('resend', () => ({
  Resend: class {
    emails = { send: async (payload: { subject: string; to: string[] }) => (sent.push(payload), { error: null }) };
    batch = { send: async () => ({ error: null }) };
  },
}));
const order: string[] = [];
vi.mock('ai', async (orig) => {
  const { fakeGenerateText } = await import('@/server/test/fake-ai');
  return {
    ...(await orig<typeof import('ai')>()),
    generateText: (call: Parameters<typeof fakeGenerateText>[0]) => (order.push(call.output ? 'verdict' : 'take'), fakeGenerateText(call)),
  };
});
const scheduled: (() => Promise<unknown>)[] = [];
vi.mock('next/server', async (orig) => ({ ...(await orig<typeof import('next/server')>()), after: (fn: () => Promise<unknown>) => scheduled.push(fn) }));

const { tradeExecuted } = await import('./announce');

beforeEach(() => {
  sent.length = 0;
  order.length = 0;
  scheduled.length = 0;
  process.env.RESEND_API_KEY = 're_test';
  delete process.env.TEST_EMAIL_OVERRIDE;
});

describe('tradeExecuted', () => {
  it('emails the league before the response, and writes the AI analysis after it', async () => {
    const [a, b, c] = [await makeTeam({ name: 'Bridge Four' }), await makeTeam({ name: 'Geckos' }), await makeTeam({ name: 'Chinballs' })];
    await makeManager(a.id, { email: 'a@example.com' });
    await makeManager(b.id, { email: 'b@example.com' });
    const player = await makePlayer({ firstName: 'Matt', lastName: 'Olson' });
    // A pick that started with a third team: the email uses its proposal-time name.
    const pick = await makePick(c.id, { currentOwnerId: b.id });
    const trade = await prisma.trade.create({
      data: {
        status: 'PROCESSED',
        initiatingTeamId: a.id,
        closedAt: new Date(),
        assets: {
          create: [
            { fromTeamId: a.id, toTeamId: b.id, playerId: player.id },
            { fromTeamId: b.id, toTeamId: a.id, draftPickId: pick.id, pickNameSnapshot: "Chinballs's 2027 1st" },
          ],
        },
      },
    });

    await tradeExecuted(trade.id);
    expect(sent).toHaveLength(1);
    expect(sent[0].subject).toMatch(/FFBL Trade: (Bridge Four & Geckos|Geckos & Bridge Four)$/);
    expect(sent[0].to.sort()).toEqual(['a@example.com', 'b@example.com']);
    expect(order).toEqual([]);

    expect(scheduled).toHaveLength(1);
    await scheduled[0]();
    expect(order).toEqual(['verdict', 'take', 'take', 'take', 'take']);
    expect((await prisma.trade.findUnique({ where: { id: trade.id } }))?.aiAnalysis).toMatchObject({ status: 'READY' });
  });

  it('never throws when the email fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await expect(tradeExecuted('no-such-trade')).resolves.toBeUndefined();
  });
});
