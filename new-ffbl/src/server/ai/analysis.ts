// The shape of Trade.aiAnalysis (PLAN step 7), and what the trade page should show for it. A
// failure is a status, never saved text: the page says the takes aren't ready, and the
// commissioner can retry. Step 9 adds the structured verdict next to the takes.
import { z } from 'zod';

export const TAKE_KEYS = ['stathead', 'scout', 'familyGuy', 'seinfeld'] as const;
export type TakeKey = (typeof TAKE_KEYS)[number];

const AnalysisSchema = z.object({
  status: z.enum(['PENDING', 'READY', 'FAILED']),
  /** OVER_CAP: the automatic run was skipped because the month's AI cap was reached. */
  reason: z.enum(['ERROR', 'OVER_CAP']).optional(),
  takes: z.object({ stathead: z.string(), scout: z.string(), familyGuy: z.string(), seinfeld: z.string() }).partial(),
  startedAt: z.string(),
  generatedAt: z.string().optional(),
});

export type TradeAnalysis = z.infer<typeof AnalysisSchema>;

/** The stored write-up, or null when there's none (or it's in the pre-step-7 shape). */
export function readAnalysis(json: unknown): TradeAnalysis | null {
  const parsed = AnalysisSchema.safeParse(json);
  return parsed.success ? parsed.data : null;
}

/** A run still PENDING after this long was dropped (after() is best-effort), so offer a retry. */
export const STALE_MS = 5 * 60 * 1000;

export type AnalysisView = { state: 'writing' } | { state: 'missing'; overCap: boolean } | { state: 'ready'; takes: TradeAnalysis['takes']; incomplete: boolean; overCap: boolean };

/** What the trade page shows: takes, "being written", or nothing yet (with a retry for the commissioner). */
export function analysisView(analysis: TradeAnalysis | null, closedAt: Date | null, now: Date): AnalysisView {
  const recent = (iso: string | Date | null | undefined) => iso != null && now.getTime() - new Date(iso).getTime() < STALE_MS;
  if (!analysis) return recent(closedAt) ? { state: 'writing' } : { state: 'missing', overCap: false };
  if (analysis.status === 'PENDING' && recent(analysis.startedAt)) return { state: 'writing' };
  const overCap = analysis.reason === 'OVER_CAP';
  const count = TAKE_KEYS.filter((k) => analysis.takes[k]).length;
  if (count === 0) return { state: 'missing', overCap };
  return { state: 'ready', takes: analysis.takes, incomplete: count < TAKE_KEYS.length, overCap };
}
