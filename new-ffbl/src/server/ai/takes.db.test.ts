import { beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '@/lib/prisma';
import { makePlayer, makeTeam } from '@/server/test/factories';
import { AI_MODELS } from './models';

// The model, faked: `answer` decides each call's reply, or throws to fail it.
type Call = { model: string; system: string; prompt: string };
const calls: Call[] = [];
let answer: (call: Call) => string = () => 'A take.';
vi.mock('ai', () => ({
  generateText: async (call: Call) => {
    calls.push(call);
    const text = answer(call);
    return { text, finishReason: text === 'CUT' ? 'length' : 'stop', usage: { inputTokens: 100, outputTokens: 50 }, providerMetadata: { gateway: { cost: '0.001' } } };
  },
}));

const { writeTradeTakes, TAKE_PROMPTS } = await import('./takes');
const { gatewayCost, monthStart } = await import('./runs');

const now = new Date('2027-01-15T12:00:00Z');
const { model, fallback } = AI_MODELS.takes;

async function processedTrade(aiAnalysis?: object) {
  const [a, b] = [await makeTeam({ name: 'Bridge Four' }), await makeTeam({ name: 'Geckos' })];
  const player = await makePlayer({ firstName: 'Matt', lastName: 'Olson' });
  return prisma.trade.create({
    data: {
      status: 'PROCESSED',
      initiatingTeamId: a.id,
      closedAt: now,
      aiAnalysis,
      assets: { create: [{ fromTeamId: a.id, toTeamId: b.id, playerId: player.id }] },
    },
  });
}

beforeEach(() => {
  calls.length = 0;
  answer = (call) => `Take for ${call.system.slice(0, 12)}`;
});

describe('writeTradeTakes', () => {
  it('writes all four takes on the job model and logs each call with its cost', async () => {
    const trade = await processedTrade();
    const analysis = await writeTradeTakes(trade.id, { manual: false, now });

    expect(analysis.status).toBe('READY');
    expect(Object.keys(analysis.takes).sort()).toEqual(['familyGuy', 'scout', 'seinfeld', 'stathead']);
    expect(calls).toHaveLength(4);
    expect(calls.every((c) => c.model === model && c.prompt.includes('Matt Olson') && c.prompt.includes('from Bridge Four to Geckos'))).toBe(true);
    expect(calls.map((c) => c.system).sort()).toEqual(Object.values(TAKE_PROMPTS).sort());

    const runs = await prisma.aiRun.findMany({ where: { tradeId: trade.id } });
    expect(runs).toHaveLength(4);
    expect(runs.every((r) => r.status === 'OK' && r.costUsd === 0.001 && r.inputTokens === 100 && r.kind === 'TAKE')).toBe(true);
    expect((await prisma.trade.findUnique({ where: { id: trade.id } }))?.aiAnalysis).toMatchObject({ status: 'READY' });
  });

  it('falls back to the second model when the first fails, and logs both', async () => {
    const trade = await processedTrade();
    answer = (call) => {
      if (call.model === model && call.system === TAKE_PROMPTS.seinfeld) throw new Error('overloaded');
      return 'ok';
    };
    const analysis = await writeTradeTakes(trade.id, { manual: false, now });

    expect(analysis.status).toBe('READY');
    const seinfeld = await prisma.aiRun.findMany({ where: { tradeId: trade.id, label: 'seinfeld' }, orderBy: { createdAt: 'asc' } });
    expect(seinfeld.map((r) => [r.model, r.status, r.error])).toEqual([
      [model, 'FAILED', 'overloaded'],
      [fallback, 'OK', null],
    ]);
  });

  it('treats a take cut off at the token limit as failed, so the fallback writes it', async () => {
    const trade = await processedTrade();
    answer = (call) => (call.model === model && call.system === TAKE_PROMPTS.familyGuy ? 'CUT' : 'whole');
    const analysis = await writeTradeTakes(trade.id, { manual: false, now });
    expect(analysis.takes.familyGuy).toBe('whole');
    expect((await prisma.aiRun.findFirst({ where: { label: 'familyGuy', model } }))?.error).toBe('Cut off at the output token limit');
  });

  it('saves a failure as a status, never as text, and Retry fills in only what is missing', async () => {
    const trade = await processedTrade();
    answer = (call) => {
      if (call.system === TAKE_PROMPTS.scout) throw new Error('down');
      return 'ok';
    };
    const failed = await writeTradeTakes(trade.id, { manual: false, now });
    expect(failed).toMatchObject({ status: 'FAILED', reason: 'ERROR' });
    expect(failed.takes.scout).toBeUndefined();

    // The automatic run happens once.
    calls.length = 0;
    await writeTradeTakes(trade.id, { manual: false, now });
    expect(calls).toHaveLength(0);

    answer = () => 'scout is back';
    const retried = await writeTradeTakes(trade.id, { manual: true, now });
    expect(calls.map((c) => c.system)).toEqual([TAKE_PROMPTS.scout]);
    expect(retried).toMatchObject({ status: 'READY', takes: { scout: 'scout is back', stathead: 'ok' } });
  });

  it('skips the automatic run over the monthly cap, but the commissioner can still run it', async () => {
    await prisma.aiRun.create({ data: { kind: 'TAKE', model, promptVersion: 'x', latencyMs: 1, status: 'OK', costUsd: 10, createdAt: monthStart(now) } });
    const trade = await processedTrade();

    expect(await writeTradeTakes(trade.id, { manual: false, now })).toMatchObject({ status: 'FAILED', reason: 'OVER_CAP', takes: {} });
    expect(calls).toHaveLength(0);

    expect((await writeTradeTakes(trade.id, { manual: true, now })).status).toBe('READY');
    expect(calls).toHaveLength(4);
  });

  it("doesn't count last month's spend toward this month's cap", async () => {
    await prisma.aiRun.create({ data: { kind: 'TAKE', model, promptVersion: 'x', latencyMs: 1, status: 'OK', costUsd: 50, createdAt: new Date('2026-12-31T23:59:00Z') } });
    const trade = await processedTrade();
    expect((await writeTradeTakes(trade.id, { manual: false, now })).status).toBe('READY');
  });

  it('replaces a write-up in the old shape', async () => {
    const trade = await processedTrade({ theStathead: '*The analytics department is experiencing technical difficulties.*' });
    expect((await writeTradeTakes(trade.id, { manual: false, now })).status).toBe('READY');
  });

  it('only writes takes for a completed trade', async () => {
    const trade = await processedTrade();
    await prisma.trade.update({ where: { id: trade.id }, data: { status: 'PENDING' } });
    await expect(writeTradeTakes(trade.id, { manual: true, now })).rejects.toMatchObject({ status: 409 });
    await expect(writeTradeTakes('nope', { manual: true, now })).rejects.toMatchObject({ status: 404 });
  });
});

describe('gatewayCost', () => {
  it("reads the Gateway's cost, and treats anything else as free", () => {
    expect(gatewayCost({ gateway: { cost: '0.0000038' } })).toBeCloseTo(0.0000038);
    expect(gatewayCost(undefined)).toBe(0);
    expect(gatewayCost({ gateway: { cost: 'n/a' } })).toBe(0);
  });
});
