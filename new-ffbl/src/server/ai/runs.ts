// Every AI model call goes through runText (PLAN step 7): it tries the job's model, then its
// fallback, and logs each attempt as an AiRun row with the cost the Vercel AI Gateway reports.
// The monthly cap and the Commish Center's AI card read those rows.
import { generateText } from 'ai';
import { prisma } from '@/lib/prisma';
import { AI_MODELS, AI_MONTHLY_CAP_USD, type AiJob } from './models';
import { summarizeAiUsage, type AiUsage } from './usage';

export type RunInput = {
  job: AiJob;
  kind: 'TAKE';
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

type Attempt = { model: string; latencyMs: number; status: 'OK' | 'FAILED'; inputTokens?: number; outputTokens?: number; costUsd?: number; error?: string };

async function record(input: RunInput, attempt: Attempt) {
  try {
    await prisma.aiRun.create({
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
    });
  } catch (err) {
    console.error('Could not log the AI run:', err);
  }
}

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
      const usage = { inputTokens: result.usage.inputTokens, outputTokens: result.usage.outputTokens, costUsd: gatewayCost(result.providerMetadata) };
      // An empty or cut-off take is a failure, so the fallback writes a whole one.
      const problem = !text ? 'Empty response' : result.finishReason === 'length' ? 'Cut off at the output token limit' : null;
      if (problem) {
        await record(input, { model, latencyMs: Date.now() - started, status: 'FAILED', ...usage, error: problem });
        continue;
      }
      await record(input, { model, latencyMs: Date.now() - started, status: 'OK', ...usage });
      return text;
    } catch (err) {
      await record(input, { model, latencyMs: Date.now() - started, status: 'FAILED', error: err instanceof Error ? err.message : String(err) });
    }
  }
  return null;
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
