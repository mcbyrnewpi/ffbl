// Writes a completed trade's AI analysis (PLAN steps 7 and 9): the facts (snapshotted), then the
// verdict (graded and checked against the facts), then the four takes, each written from the facts
// and the verdict so they agree. Runs after the trade completes, and again on the commissioner's
// Retry, which keeps the saved facts and verdict and fills in only what's missing.
import { prisma } from '@/lib/prisma';
import { conflict, notFound } from '@/server/http';
import { readAnalysis, TAKE_KEYS, type TradeAnalysis } from './analysis';
import { renderContext, type TradeContext } from './context';
import { loadTradeContext } from './context-load';
import { PROMPT_VERSION, scriptDirection, TAKE_PROMPTS, VERDICT_SYSTEM } from './prompts';
import { markInvalid, overCap, runObject, runText } from './runs';
import { checkVerdict, renderVerdict, VerdictSchema, type Verdict } from './verdict';

/** Writes and checks the verdict: one retry with the problems listed, then null. */
export async function writeVerdict(ctx: TradeContext, tradeId: string): Promise<Verdict | null> {
  const facts = `FACTS\n\n${renderContext(ctx)}`;
  let prompt = `${facts}\n\nGive your verdict on this trade.`;
  for (let attempt = 1; attempt <= 2; attempt++) {
    const reply = await runObject(
      { job: 'verdict', kind: 'VERDICT', label: `attempt ${attempt}`, tradeId, promptVersion: PROMPT_VERSION, system: VERDICT_SYSTEM, prompt },
      VerdictSchema,
    );
    if (!reply) return null;
    const problems = checkVerdict(reply.value, ctx);
    if (problems.length === 0) return reply.value;
    await markInvalid(reply.runId, problems);
    prompt = `${facts}\n\nYour previous verdict had these problems:\n${problems.map((p) => `- ${p}`).join('\n')}\n\nGive a corrected verdict on this trade.`;
  }
  return null;
}

const save = (tradeId: string, analysis: TradeAnalysis) => prisma.trade.update({ where: { id: tradeId }, data: { aiAnalysis: analysis } });

/**
 * Automatic (`manual: false`): runs once, and not over the monthly cap. The commissioner's run
 * (`manual: true`) fills in whatever is missing, cap or not.
 */
export async function writeTradeAnalysis(tradeId: string, opts: { manual: boolean; now?: Date }): Promise<TradeAnalysis> {
  const now = opts.now ?? new Date();
  const trade = await prisma.trade.findUnique({ where: { id: tradeId }, select: { status: true, aiAnalysis: true } });
  if (!trade) throw notFound('Trade not found.');
  if (trade.status !== 'PROCESSED') throw conflict('Only a completed trade gets an AI analysis.');

  const existing = readAnalysis(trade.aiAnalysis);
  if (!opts.manual && existing) return existing;
  const takes = { ...existing?.takes };
  const missing = TAKE_KEYS.filter((k) => !takes[k]);
  if (existing?.verdict && missing.length === 0) return existing;
  const startedAt = now.toISOString();

  if (!opts.manual && (await overCap(now))) {
    const skipped: TradeAnalysis = { status: 'FAILED', reason: 'OVER_CAP', takes, startedAt };
    await save(tradeId, skipped);
    return skipped;
  }

  // The facts as they stand now, kept for every later retry.
  const context = existing?.context ?? (await loadTradeContext(tradeId, now));
  await save(tradeId, { status: 'PENDING', context, verdict: existing?.verdict, takes, startedAt });

  const verdict = existing?.verdict ?? (await writeVerdict(context, tradeId));
  if (!verdict) {
    const failed: TradeAnalysis = { status: 'FAILED', reason: 'ERROR', context, takes, startedAt };
    await save(tradeId, failed);
    return failed;
  }

  const base = `FACTS\n\n${renderContext(context)}\n\n${renderVerdict(verdict)}`;
  const written = await Promise.all(
    missing.map(async (key) => {
      const direction = scriptDirection(key, Math.random, context.draftNight);
      const prompt = direction ? `${base}\n\nDIRECTION: ${direction}\n\nWrite the script.` : `${base}\n\nWrite your take on this trade.`;
      // The label carries the direction, so the AI usage log shows which setting and cameo each script got.
      const label = direction ? `${key}: ${direction}`.slice(0, 190) : key;
      return [
        key,
        await runText({ job: direction ? 'scripts' : 'takes', kind: 'TAKE', label, tradeId, promptVersion: PROMPT_VERSION, system: TAKE_PROMPTS[key], prompt }),
      ] as const;
    }),
  );
  for (const [key, text] of written) if (text) takes[key] = text;

  const complete = TAKE_KEYS.every((k) => takes[k]);
  const analysis: TradeAnalysis = complete
    ? { status: 'READY', context, verdict, takes, startedAt, generatedAt: new Date().toISOString() }
    : { status: 'FAILED', reason: 'ERROR', context, verdict, takes, startedAt };
  await save(tradeId, analysis);
  return analysis;
}
