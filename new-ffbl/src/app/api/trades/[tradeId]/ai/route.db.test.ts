import { beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '@/lib/prisma';
import { makePlayer, makeTeam, makeUser } from '@/server/test/factories';

let viewer = { id: '', role: 'COMMISH' };
vi.mock('next-auth', () => ({ getServerSession: async () => ({ user: viewer }) }));
vi.mock('ai', async (orig) => ({ ...(await orig<typeof import('ai')>()), generateText: (await import('@/server/test/fake-ai')).fakeGenerateText }));

const { POST } = await import('./route');
const { GET: usage } = await import('../../../admin/ai-usage/route');
const retry = (tradeId: string) => POST(new Request(`http://localhost/api/trades/${tradeId}/ai`, { method: 'POST' }), { params: Promise.resolve({ tradeId }) });

async function processedTrade() {
  const [a, b] = [await makeTeam(), await makeTeam()];
  return prisma.trade.create({
    data: { status: 'PROCESSED', initiatingTeamId: a.id, closedAt: new Date(), assets: { create: [{ fromTeamId: a.id, toTeamId: b.id, playerId: (await makePlayer()).id }] } },
  });
}

beforeEach(async () => {
  viewer = { id: (await makeUser({ role: 'COMMISH' })).id, role: 'COMMISH' };
});

describe('POST /api/trades/[tradeId]/ai', () => {
  it('is for the commissioner only', async () => {
    const trade = await processedTrade();
    viewer = { id: (await makeUser({ role: 'OWNER' })).id, role: 'OWNER' };
    expect((await retry(trade.id)).status).toBe(403);
    expect((await usage()).status).toBe(403);
  });

  it('writes the verdict and takes, and says whether it ran over the cap', async () => {
    const trade = await processedTrade();
    const res = await retry(trade.id);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ analysis: { status: 'READY' }, overCap: false });

    const month = await (await usage()).json();
    expect(month).toMatchObject({ runs: 5, cap: 10, advice: 'ok', message: 'Well under the $10.00 monthly cap.' });
    expect(month.spent).toBeCloseTo(0.005);
  });

  it('runs over the cap, and says so', async () => {
    await prisma.aiRun.create({ data: { kind: 'TAKE', model: 'm', promptVersion: 'x', latencyMs: 1, status: 'OK', costUsd: 12 } });
    const trade = await processedTrade();
    expect(await (await retry(trade.id)).json()).toMatchObject({ analysis: { status: 'READY' }, overCap: true });
  });

  it("refuses a trade that isn't complete", async () => {
    const trade = await processedTrade();
    await prisma.trade.update({ where: { id: trade.id }, data: { status: 'PENDING' } });
    expect((await retry(trade.id)).status).toBe(409);
  });
});
