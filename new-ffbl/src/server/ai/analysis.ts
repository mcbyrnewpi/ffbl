// The shape of Trade.aiAnalysis (PLAN steps 7 and 9), and what the trade page should show for it.
// It holds the facts as they stood when the trade completed, the verdict, and the four takes. A
// failure is a status, never saved text: the page says the analysis isn't ready, and the
// commissioner can retry, which keeps the saved facts and fills in only what's missing.
import { z } from 'zod';
import type { TradeContext } from './context';
import { VerdictSchema, type Verdict } from './verdict';

// R&D (Current Value) and Front Office (Dynasty Outlook) replaced Stats Guy and Dynasty Guy (owner, 2027-01-01).
export const TAKE_KEYS = ['rnd', 'frontOffice', 'familyGuy', 'seinfeld'] as const;
export type TakeKey = (typeof TAKE_KEYS)[number];

const ContextSchema = z.custom<TradeContext>((v) => typeof v === 'object' && v !== null && (v as { version?: unknown }).version === 1);

const AnalysisSchema = z.object({
  status: z.enum(['PENDING', 'READY', 'FAILED']),
  /** OVER_CAP: the automatic run was skipped because the month's AI cap was reached. */
  reason: z.enum(['ERROR', 'OVER_CAP']).optional(),
  context: ContextSchema.optional(),
  verdict: VerdictSchema.optional(),
  takes: z.object({ rnd: z.string(), frontOffice: z.string(), familyGuy: z.string(), seinfeld: z.string() }).partial(),
  startedAt: z.string(),
  generatedAt: z.string().optional(),
});

export type TradeAnalysis = z.infer<typeof AnalysisSchema>;

/** The stored write-up, or null when there's none (or it's in an older shape). */
export function readAnalysis(json: unknown): TradeAnalysis | null {
  const parsed = AnalysisSchema.safeParse(json);
  return parsed.success ? parsed.data : null;
}

/** A run still PENDING after this long was dropped (after() is best-effort), so offer a retry. */
export const STALE_MS = 5 * 60 * 1000;

export type AnalysisView =
  | { state: 'writing' }
  | { state: 'missing'; overCap: boolean }
  | { state: 'ready'; verdict: Verdict | null; takes: TradeAnalysis['takes']; incomplete: boolean; overCap: boolean };

/** What the trade page shows: the verdict and takes, "being written", or nothing yet (with a retry for the commissioner). */
export function analysisView(analysis: TradeAnalysis | null, closedAt: Date | null, now: Date): AnalysisView {
  const recent = (iso: string | Date | null | undefined) => iso != null && now.getTime() - new Date(iso).getTime() < STALE_MS;
  if (!analysis) return recent(closedAt) ? { state: 'writing' } : { state: 'missing', overCap: false };
  if (analysis.status === 'PENDING' && recent(analysis.startedAt)) return { state: 'writing' };
  const overCap = analysis.reason === 'OVER_CAP';
  const count = TAKE_KEYS.filter((k) => analysis.takes[k]).length;
  if (!analysis.verdict && count === 0) return { state: 'missing', overCap };
  return { state: 'ready', verdict: analysis.verdict ?? null, takes: analysis.takes, incomplete: !analysis.verdict || count < TAKE_KEYS.length, overCap };
}
