// This month's AI spend against the cap, for the Commish Center (PLAN step 7). Pure, so the card
// can use it too; runs.ts loads the rows.
import { AI_MONTHLY_CAP_USD } from './models';

type RunRow = { model: string; status: string; costUsd: number };

export type AiUsage = {
  cap: number;
  spent: number;
  runs: number;
  failed: number;
  byModel: { model: string; runs: number; spent: number }[];
  /** ok; watch: 80% of the cap or more; over: automatic runs are paused until next month. */
  advice: 'ok' | 'watch' | 'over';
};

export function summarizeAiUsage(rows: RunRow[], cap = AI_MONTHLY_CAP_USD): AiUsage {
  const models = new Map<string, { runs: number; spent: number }>();
  for (const r of rows) {
    const m = models.get(r.model) ?? { runs: 0, spent: 0 };
    models.set(r.model, { runs: m.runs + 1, spent: m.spent + r.costUsd });
  }
  const spent = rows.reduce((n, r) => n + r.costUsd, 0);
  return {
    cap,
    spent,
    runs: rows.length,
    failed: rows.filter((r) => r.status !== 'OK').length,
    byModel: [...models].map(([model, m]) => ({ model, ...m })).sort((a, b) => b.spent - a.spent || b.runs - a.runs),
    advice: spent >= cap ? 'over' : spent >= cap * 0.8 ? 'watch' : 'ok',
  };
}

export const dollars = (n: number) => (n > 0 && n < 0.01 ? 'under $0.01' : `$${n.toFixed(2)}`);

/** One line on where the month stands, for the Commish Center. */
export function aiUsageMessage(usage: AiUsage): string {
  if (usage.advice === 'over')
    return `This month's AI spend reached the ${dollars(usage.cap)} cap, so trades won't get takes automatically until next month. You can still run them by hand from a trade page.`;
  if (usage.advice === 'watch') return `${dollars(usage.spent)} of the ${dollars(usage.cap)} cap used. Automatic takes stop at the cap.`;
  return `Well under the ${dollars(usage.cap)} monthly cap.`;
}
