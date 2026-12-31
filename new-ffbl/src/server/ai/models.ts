// Which model does each AI job (PLAN step 7). Every model is reached through the Vercel AI Gateway
// by its Gateway ID, so switching model or provider is a change here, not in code. The Gateway
// already retries other hosts of the same model; the fallback covers the model itself failing.
// Step 10's evals pick the models for good. Until then (owner, 2027-01-01): Claude Haiku 5.5, which
// answered reliably where Gemini often didn't, with GPT-6 Luna (same price, other provider) behind it.

export type AiJobConfig = { model: string; fallback: string; timeoutMs: number; maxOutputTokens: number };

export const AI_MODELS = {
  // Thinking counts toward maxOutputTokens: Haiku 5.5 spent ~550 tokens thinking on a 230-token take.
  takes: { model: 'anthropic/claude-haiku-5.5', fallback: 'openai/gpt-6-luna', timeoutMs: 30_000, maxOutputTokens: 4_000 },
} as const satisfies Record<string, AiJobConfig>;

export type AiJob = keyof typeof AI_MODELS;

/** Automatic runs stop once the month's AI spend reaches this; the commissioner can still run one (owner, 2027-01-01). */
export const AI_MONTHLY_CAP_USD = 10;
