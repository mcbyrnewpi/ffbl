import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { makeLeagueSettings, makePick, makePlayer, makeSeason, makeTeam } from '@/server/test/factories';
import { AI_MODELS } from './models';
import type { Verdict } from './verdict';

// The model, faked. `answer` writes each take (or throws to fail it); `judge` returns each verdict.
type Call = { model: string; system: string; prompt: string; output?: unknown };
const calls: Call[] = [];
let answer: (call: Call) => string;
let judge: (call: Call) => Verdict;
vi.mock('ai', async (orig) => ({
  ...(await orig<typeof import('ai')>()),
  generateText: async (call: Call) => {
    calls.push(call);
    const meta = { usage: { inputTokens: 100, outputTokens: 50 }, providerMetadata: { gateway: { cost: '0.001' } } };
    if (call.output) return { output: judge(call), finishReason: 'stop', ...meta };
    const text = answer(call);
    return { text, finishReason: text === 'CUT' ? 'length' : 'stop', ...meta };
  },
}));

const { writeTradeAnalysis } = await import('./write');
const { TAKE_PROMPTS, VERDICT_SYSTEM } = await import('./prompts');
const { gatewayCost, monthStart } = await import('./runs');

const now = new Date('2027-01-15T12:00:00Z');
const { model } = AI_MODELS.takes;
const scripts = AI_MODELS.scripts;
const verdictModel = AI_MODELS.verdict.model;

const goodVerdict = (): Verdict => ({
  teams: [
    { team: 'Bridge Four', thisSeason: 'C', longTerm: 'B', overall: 'B-', summary: 'Fine for a rebuilding team.' },
    { team: 'Geckos', thisSeason: 'B', longTerm: 'C', overall: 'B', summary: 'Gets the bat.' },
  ],
  thisSeasonWinner: 'Geckos',
  longTermWinner: 'Bridge Four',
  reasons: [
    { text: 'Olson is the bat in this deal.', facts: ['P1.bio'] },
    { text: 'Bridge Four sends him away.', facts: ['P1.bio'] },
    { text: 'The Geckos take him on.', facts: ['P1.bio'] },
  ],
  confidence: 'low',
  confidenceNote: 'Few facts.',
});
const verdictCalls = () => calls.filter((c) => c.output);
const takeCalls = () => calls.filter((c) => !c.output);

async function processedTrade(aiAnalysis?: object) {
  const [a, b] = [await makeTeam({ name: 'Bridge Four' }), await makeTeam({ name: 'Geckos' })];
  const player = await makePlayer({ firstName: 'Matt', lastName: 'Olson' });
  const trade = await prisma.trade.create({
    data: { status: 'PROCESSED', initiatingTeamId: a.id, closedAt: now, aiAnalysis, assets: { create: [{ fromTeamId: a.id, toTeamId: b.id, playerId: player.id }] } },
  });
  return { ...trade, playerId: player.id };
}

beforeEach(() => {
  calls.length = 0;
  answer = (call) => `Take for ${call.system.slice(0, 20)}`;
  judge = goodVerdict;
  vi.stubGlobal('fetch', async () => Response.json({ people: [] }));
});
afterEach(() => vi.unstubAllGlobals());

describe('writeTradeAnalysis', () => {
  it('builds the facts, writes a checked verdict, then four takes from the facts and the verdict', async () => {
    const trade = await processedTrade();
    const analysis = await writeTradeAnalysis(trade.id, { manual: false, now });

    expect(analysis.status).toBe('READY');
    expect(analysis.context?.assets[0]).toMatchObject({ key: 'P1', name: 'Matt Olson', from: 'Bridge Four', to: 'Geckos' });
    expect(analysis.verdict?.thisSeasonWinner).toBe('Geckos');
    expect(Object.keys(analysis.takes).sort()).toEqual(['familyGuy', 'frontOffice', 'rnd', 'seinfeld']);

    const [verdictCall] = verdictCalls();
    expect(verdictCall).toMatchObject({ model: verdictModel, system: VERDICT_SYSTEM });
    expect(verdictCall.prompt).toContain('[P1] Matt Olson (player), from Bridge Four to Geckos');
    expect(
      takeCalls()
        .map((c) => c.system)
        .sort(),
    ).toEqual(Object.values(TAKE_PROMPTS).sort());
    // The analysis takes use the takes model, the two scripts the scripts model.
    const isScript = (c: { system: string }) => c.system === TAKE_PROMPTS.familyGuy || c.system === TAKE_PROMPTS.seinfeld;
    expect(
      takeCalls()
        .map((c) => c.model)
        .sort(),
    ).toEqual([model, model, scripts.model, scripts.model].sort());
    expect(
      takeCalls().every(
        (c) => c.model === (isScript(c) ? scripts.model : model) && c.prompt.includes('P1.bio') && c.prompt.includes('Geckos: This season B, Long term C, Overall B.'),
      ),
    ).toBe(true);

    const runs = await prisma.aiRun.findMany({ where: { tradeId: trade.id } });
    expect(runs.map((r) => r.kind).sort()).toEqual(['TAKE', 'TAKE', 'TAKE', 'TAKE', 'VERDICT']);
    expect(runs.every((r) => r.status === 'OK' && r.costUsd === 0.001)).toBe(true);
  });

  it('sends a verdict that fails the grounding check back once, with the problems', async () => {
    const trade = await processedTrade();
    let attempt = 0;
    judge = () => (++attempt === 1 ? { ...goodVerdict(), reasons: [{ text: 'Olson hit 43 HR.', facts: ['P9.mlb'] }, ...goodVerdict().reasons] } : goodVerdict());
    const analysis = await writeTradeAnalysis(trade.id, { manual: false, now });

    expect(analysis.status).toBe('READY');
    expect(verdictCalls()[1].prompt).toContain("Reason 1 cites facts that don't exist: P9.mlb.");
    const runs = await prisma.aiRun.findMany({ where: { kind: 'VERDICT' }, orderBy: { createdAt: 'asc' } });
    expect(runs.map((r) => r.status)).toEqual(['INVALID', 'OK']);
    expect(runs[0].error).toContain('P9.mlb');
  });

  it('gives up on a verdict that fails twice, keeping the facts, and writes no takes', async () => {
    const trade = await processedTrade();
    judge = () => ({ ...goodVerdict(), thisSeasonWinner: 'Chinballs' });
    const failed = await writeTradeAnalysis(trade.id, { manual: false, now });

    expect(failed).toMatchObject({ status: 'FAILED', reason: 'ERROR' });
    expect(failed.verdict).toBeUndefined();
    expect(failed.context?.assets[0].name).toBe('Matt Olson');
    expect(verdictCalls()).toHaveLength(2);
    expect(takeCalls()).toHaveLength(0);

    // Retry judges the trade as it stood: the saved facts, not today's player.
    await prisma.player.update({ where: { id: trade.playerId }, data: { firstName: 'Matthew' } });
    judge = goodVerdict;
    const retried = await writeTradeAnalysis(trade.id, { manual: true, now });
    expect(retried.status).toBe('READY');
    expect(verdictCalls().at(-1)!.prompt).toContain('Matt Olson');
    expect(verdictCalls().at(-1)!.prompt).not.toContain('Matthew');
  });

  it('falls back to the second model when a take fails, and logs both', async () => {
    const trade = await processedTrade();
    answer = (call) => {
      if (call.model === scripts.model && call.system === TAKE_PROMPTS.seinfeld) throw new Error('overloaded');
      return 'ok';
    };
    expect((await writeTradeAnalysis(trade.id, { manual: false, now })).status).toBe('READY');
    const seinfeld = await prisma.aiRun.findMany({ where: { tradeId: trade.id, label: { startsWith: 'seinfeld' } }, orderBy: { createdAt: 'asc' } });
    expect(seinfeld.map((r) => [r.model, r.status, r.error])).toEqual([
      [scripts.model, 'FAILED', 'overloaded'],
      [scripts.fallback, 'OK', null],
    ]);
  });

  it('treats a take cut off at the token limit as failed, so the fallback writes it', async () => {
    const trade = await processedTrade();
    answer = (call) => (call.model === scripts.model && call.system === TAKE_PROMPTS.familyGuy ? 'CUT' : 'whole');
    expect((await writeTradeAnalysis(trade.id, { manual: false, now })).takes.familyGuy).toBe('whole');
    expect((await prisma.aiRun.findFirst({ where: { label: { startsWith: 'familyGuy' }, model: scripts.model } }))?.error).toBe('Cut off at the output token limit');
  });

  it('plays a trade made during the live draft as a draft-night trade', async () => {
    await makeSeason(2027, { phase: 'POST_COMPLIANCE' });
    await makeLeagueSettings({ activeSeason: 2027, currentSeason: 2026, isDraftOpen: true });
    const team = await makeTeam();
    await makePick(team.id, { year: 2027, pickNumber: 1, playerId: (await makePlayer()).id });
    await makePick(team.id, { year: 2027, round: 2, pickNumber: 2 });
    const trade = await processedTrade();
    const seinfeld = async () => {
      calls.length = 0;
      await prisma.trade.update({ where: { id: trade.id }, data: { aiAnalysis: Prisma.DbNull } });
      await writeTradeAnalysis(trade.id, { manual: false, now });
      return calls.find((c) => c.system === TAKE_PROMPTS.seinfeld)!.prompt;
    };
    const live = await seinfeld();
    expect(live).toContain("It's draft night: the 2027 draft is live, with 1 pick made and pick #2 on the clock.");
    expect(live).toMatch(/DIRECTION: Set it in .*draft/);

    // The same open draft in the offseason (a switch left on) isn't draft night.
    await makeSeason(2027, { phase: 'OFFSEASON' });
    expect(await seinfeld()).not.toContain('draft night');
  });

  it('gives each script a direction, and logs it with the run', async () => {
    const trade = await processedTrade();
    await writeTradeAnalysis(trade.id, { manual: false, now });
    const script = calls.find((c) => c.system === TAKE_PROMPTS.seinfeld)!;
    expect(script.prompt).toMatch(/DIRECTION: Set it in .+\n\nWrite the script\.$/);
    expect(calls.find((c) => c.system === TAKE_PROMPTS.rnd)!.prompt).not.toContain('DIRECTION');
    expect((await prisma.aiRun.findFirst({ where: { tradeId: trade.id, label: { startsWith: 'seinfeld' } } }))?.label).toMatch(/^seinfeld: Set it in /);
  });

  it('saves a failure as a status, never as text, and Retry fills in only the missing takes', async () => {
    const trade = await processedTrade();
    answer = (call) => {
      if (call.system === TAKE_PROMPTS.frontOffice) throw new Error('down');
      return 'ok';
    };
    const failed = await writeTradeAnalysis(trade.id, { manual: false, now });
    expect(failed).toMatchObject({ status: 'FAILED', reason: 'ERROR' });
    expect(failed.takes.frontOffice).toBeUndefined();

    // The automatic run happens once.
    calls.length = 0;
    await writeTradeAnalysis(trade.id, { manual: false, now });
    expect(calls).toHaveLength(0);

    answer = () => 'front office is back';
    const retried = await writeTradeAnalysis(trade.id, { manual: true, now });
    expect(verdictCalls()).toHaveLength(0);
    expect(takeCalls().map((c) => c.system)).toEqual([TAKE_PROMPTS.frontOffice]);
    expect(retried).toMatchObject({ status: 'READY', takes: { frontOffice: 'front office is back', rnd: 'ok' } });
  });

  it('skips the automatic run over the monthly cap, but the commissioner can still run it', async () => {
    await prisma.aiRun.create({ data: { kind: 'TAKE', model, promptVersion: 'x', latencyMs: 1, status: 'OK', costUsd: 10, createdAt: monthStart(now) } });
    const trade = await processedTrade();

    expect(await writeTradeAnalysis(trade.id, { manual: false, now })).toMatchObject({ status: 'FAILED', reason: 'OVER_CAP', takes: {} });
    expect(calls).toHaveLength(0);

    expect((await writeTradeAnalysis(trade.id, { manual: true, now })).status).toBe('READY');
    expect(calls).toHaveLength(5);
  });

  it("doesn't count last month's spend toward this month's cap", async () => {
    await prisma.aiRun.create({ data: { kind: 'TAKE', model, promptVersion: 'x', latencyMs: 1, status: 'OK', costUsd: 50, createdAt: new Date('2026-12-31T23:59:00Z') } });
    const trade = await processedTrade();
    expect((await writeTradeAnalysis(trade.id, { manual: false, now })).status).toBe('READY');
  });

  it('fills in a step 7 write-up (old take names, no verdict) on Retry', async () => {
    const trade = await processedTrade({ status: 'READY', takes: { stathead: 'old', seinfeld: 'old' }, startedAt: now.toISOString() });
    const retried = await writeTradeAnalysis(trade.id, { manual: true, now });
    expect(retried.status).toBe('READY');
    expect(retried.verdict).toBeDefined();
    // Seinfeld kept its name, so its old take stays; the rest are written.
    expect(
      takeCalls()
        .map((c) => c.system)
        .sort(),
    ).toEqual([TAKE_PROMPTS.familyGuy, TAKE_PROMPTS.frontOffice, TAKE_PROMPTS.rnd].sort());
  });

  it('only analyzes a completed trade', async () => {
    const trade = await processedTrade();
    await prisma.trade.update({ where: { id: trade.id }, data: { status: 'PENDING' } });
    await expect(writeTradeAnalysis(trade.id, { manual: true, now })).rejects.toMatchObject({ status: 409 });
    await expect(writeTradeAnalysis('nope', { manual: true, now })).rejects.toMatchObject({ status: 404 });
  });
});

describe('gatewayCost', () => {
  it("reads the Gateway's cost, and treats anything else as free", () => {
    expect(gatewayCost({ gateway: { cost: '0.0000038' } })).toBeCloseTo(0.0000038);
    expect(gatewayCost(undefined)).toBe(0);
    expect(gatewayCost({ gateway: { cost: 'n/a' } })).toBe(0);
  });
});
