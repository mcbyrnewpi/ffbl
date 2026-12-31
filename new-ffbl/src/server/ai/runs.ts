// Every AI model call goes through runText or runObject (PLAN steps 7 and 9): each tries the job's
// model, then its fallback, and logs every attempt as an AiRun row with the cost the Vercel AI
// Gateway reports. The monthly cap and the Commish Center's AI card read those rows.
import { generateText, NoObjectGeneratedError, Output } from 'ai';
import type { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { AI_MODELS, AI_MONTHLY_CAP_USD, type AiJob } from './models';
import { summarizeAiUsage, type AiUsage } from './usage';

export type RunInput = {
  job: AiJob;
  kind: 'TAKE' | 'VERDICT';
  label?: string;
  tradeId?: string;
  promptVersion: string;
  system: string;
  prompt: string;
};

/** The Gateway's cost for a call, in dollars, from the response's provider metadata. */
export function gatewayCost(metadata: unknown): number {
  const cost = Number((metadata as { gateway?: { cost?: unknown } } | undefined)?.gateway?.cost);
  return Number.isFinite(cost) && cost > 0 ? cost : 0;
}

type Usage = { inputTokens?: number; outputTokens?: number; costUsd?: number };
type Attempt = Usage & { model: string; latencyMs: number; status: 'OK' | 'FAILED'; error?: string };

async function record(input: RunInput, attempt: Attempt): Promise<string | null> {
  try {
    const row = await prisma.aiRun.create({
      data: {
        kind: input.kind,
        label: input.label,
        tradeId: input.tradeId,
        promptVersion: input.promptVersion,
        model: attempt.model,
        latencyMs: attempt.latencyMs,
        status: attempt.status,
        inputTokens: attempt.inputTokens ?? 0,
        outputTokens: attempt.outputTokens ?? 0,
        costUsd: attempt.costUsd ?? 0,
        error: attempt.error?.slice(0, 500),
      },
      select: { id: true },
    });
    return row.id;
  } catch (err) {
    console.error('Could not log the AI run:', err);
    return null;
  }
}

const usageOf = (result: { usage?: { inputTokens?: number; outputTokens?: number }; providerMetadata?: unknown }): Usage => ({
  inputTokens: result.usage?.inputTokens,
  outputTokens: result.usage?.outputTokens,
  costUsd: gatewayCost(result.providerMetadata),
});

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** The job's model, then its fallback. Returns the text, or null when both fail. Never throws. */
export async function runText(input: RunInput): Promise<string | null> {
  const job = AI_MODELS[input.job];
  for (const model of [job.model, job.fallback]) {
    const started = Date.now();
    try {
      const result = await generateText({
        model,
        system: input.system,
        prompt: input.prompt,
        maxOutputTokens: job.maxOutputTokens,
        abortSignal: AbortSignal.timeout(job.timeoutMs),
      });
      const text = result.text.trim();
      // An empty or cut-off take is a failure, so the fallback writes a whole one.
      const problem = !text ? 'Empty response' : result.finishReason === 'length' ? 'Cut off at the output token limit' : null;
      await record(input, { model, latencyMs: Date.now() - started, status: problem ? 'FAILED' : 'OK', ...usageOf(result), error: problem ?? undefined });
      if (!problem) return text;
    } catch (err) {
      await record(input, { model, latencyMs: Date.now() - started, status: 'FAILED', error: message(err) });
    }
  }
  return null;
}

/**
 * Structured output, checked against `schema`: the job's model, then its fallback. Returns the
 * value and its AiRun id (so a later check can mark it INVALID), or null when both fail. Never throws.
 */
export async function runObject<T>(input: RunInput, schema: z.ZodType<T>): Promise<{ value: T; runId: string | null } | null> {
  const job = AI_MODELS[input.job];
  for (const model of [job.model, job.fallback]) {
    const started = Date.now();
    try {
      const result = await generateText({
        model,
        system: input.system,
        prompt: input.prompt,
        output: Output.object({ schema }),
        maxOutputTokens: job.maxOutputTokens,
        abortSignal: AbortSignal.timeout(job.timeoutMs),
      });
      const runId = await record(input, { model, latencyMs: Date.now() - started, status: 'OK', ...usageOf(result) });
      return { value: result.output as T, runId };
    } catch (err) {
      // A reply that didn't fit the schema was still paid for.
      const usage = NoObjectGeneratedError.isInstance(err) ? { inputTokens: err.usage?.inputTokens, outputTokens: err.usage?.outputTokens } : {};
      await record(input, { model, latencyMs: Date.now() - started, status: 'FAILED', ...usage, error: message(err) });
    }
  }
  return null;
}

/** A structured reply that failed the code's own checks (the grounding check). */
export async function markInvalid(runId: string | null, problems: string[]) {
  if (!runId) return;
  await prisma.aiRun
    .update({ where: { id: runId }, data: { status: 'INVALID', error: problems.join(' | ').slice(0, 500) } })
    .catch((err) => console.error('Could not mark the AI run invalid:', err));
}

/** The first moment of `now`'s month, in UTC. */
export const monthStart = (now: Date) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));

export async function monthSpend(now: Date): Promise<number> {
  const sum = await prisma.aiRun.aggregate({ where: { createdAt: { gte: monthStart(now) } }, _sum: { costUsd: true } });
  return sum._sum.costUsd ?? 0;
}

export async function overCap(now: Date): Promise<boolean> {
  return (await monthSpend(now)) >= AI_MONTHLY_CAP_USD;
}

export async function loadAiUsage(now = new Date()): Promise<AiUsage> {
  const rows = await prisma.aiRun.findMany({ where: { createdAt: { gte: monthStart(now) } }, select: { model: true, status: true, costUsd: true } });
  return summarizeAiUsage(rows);
}
