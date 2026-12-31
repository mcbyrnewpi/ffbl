// The verdict on a trade (PLAN step 9; owner, 2027-01-01): one shared judgment every take retells.
// Letter grades per team on three horizons (This season, Long term, Overall), a winner for each
// horizon, 3 to 5 reasons that cite fact ids, and a confidence. The grounding check holds it to
// the facts.
// Pure: write.ts runs the model.
import { z } from 'zod';
import { factIndex, type TradeContext } from './context';

export const GRADES = ['A+', 'A', 'A-', 'B+', 'B', 'B-', 'C+', 'C', 'C-', 'D+', 'D', 'D-', 'F'] as const;
const Grade = z.enum(GRADES);

// No min/max on arrays: not every provider's structured output accepts them, so the check counts.
export const VerdictSchema = z.object({
  teams: z.array(
    z.object({
      team: z.string().describe('Team name exactly as given'),
      thisSeason: Grade,
      longTerm: Grade,
      overall: Grade,
      summary: z.string().describe("One or two sentences on the overall grade, given this team's situation"),
    }),
  ),
  thisSeasonWinner: z.string().describe('A team name exactly as given, or "Even"'),
  longTermWinner: z.string().describe('A team name exactly as given, or "Even"'),
  reasons: z.array(z.object({ text: z.string(), facts: z.array(z.string()).describe('Ids of the facts this reason uses') })).describe('3 to 5 reasons'),
  confidence: z.enum(['low', 'medium', 'high']),
  confidenceNote: z.string().describe('One sentence on what the confidence rests on'),
});

export type Verdict = z.infer<typeof VerdictSchema>;

// Numbers as written: 43, .885, 2026, 3.41, #13 (the # is dropped), 1,234.
const NUMBER = /\d[\d,]*(?:\.\d+)?|\.\d+/g;
const norm = (n: string) => {
  const plain = n.replace(/,/g, '');
  return plain.includes('.') ? String(Number(plain)).replace(/^0\./, '.') : plain;
};
const numbersIn = (text: string) => new Set((text.match(NUMBER) ?? []).map(norm));
// Small counts ("2 to 5 seasons", "3 picks") and the league's 6x6 are fine without a fact.
const FREE = new Set(['0', '1', '2', '3', '4', '5', '6', '12']);

/** Everything wrong with a verdict, judged against the facts. Empty means it's grounded. */
export function checkVerdict(v: Verdict, ctx: TradeContext): string[] {
  const problems: string[] = [];
  const facts = factIndex(ctx);
  const names = ctx.teams.map((t) => t.name);
  const allNumbers = numbersIn([...facts.values(), ctx.asOf, ctx.seasonNote].join(' '));

  const graded = v.teams.map((t) => t.team);
  for (const name of names) if (!graded.includes(name)) problems.push(`No grades for ${name}.`);
  for (const name of graded) if (!names.includes(name)) problems.push(`"${name}" is not a team in this trade.`);
  for (const [label, winner] of [
    ['thisSeasonWinner', v.thisSeasonWinner],
    ['longTermWinner', v.longTermWinner],
  ])
    if (winner !== 'Even' && !names.includes(winner)) problems.push(`${label} "${winner}" must be a team in the trade or "Even".`);

  if (v.reasons.length < 3 || v.reasons.length > 5) problems.push(`Give 3 to 5 reasons, not ${v.reasons.length}.`);
  v.reasons.forEach((r, i) => {
    if (r.facts.length === 0) problems.push(`Reason ${i + 1} cites no facts.`);
    const unknown = r.facts.filter((id) => !facts.has(id));
    if (unknown.length) problems.push(`Reason ${i + 1} cites facts that don't exist: ${unknown.join(', ')}.`);
    const cited = numbersIn(r.facts.map((id) => facts.get(id) ?? '').join(' '));
    const invented = [...numbersIn(r.text)].filter((n) => !cited.has(n) && !FREE.has(n));
    if (invented.length) problems.push(`Reason ${i + 1} uses numbers not in the facts it cites: ${invented.join(', ')}.`);
  });
  for (const t of v.teams) {
    const invented = [...numbersIn(t.summary)].filter((n) => !allNumbers.has(n) && !FREE.has(n));
    if (invented.length) problems.push(`${t.team}'s summary uses numbers not in the facts: ${invented.join(', ')}.`);
  }
  // League members read this text: the prompt's scaffolding ("the FACTS", "P1.mlb") must not show through.
  const shown: [string, string][] = [
    ...v.teams.map((t): [string, string] => [`${t.team}'s summary`, t.summary]),
    ...v.reasons.map((r, i): [string, string] => [`Reason ${i + 1}`, r.text]),
    ['The confidence note', v.confidenceNote],
  ];
  for (const [label, text] of shown) if (SCAFFOLDING.test(text)) problems.push(`${label} mentions the facts or a fact id; write it as if you simply know.`);
  return problems;
}

const SCAFFOLDING = /\bFACTS\b|\b[PKT]\d+\.[a-z]\w*/;

/** The verdict as the takes read it. */
export function renderVerdict(v: Verdict): string {
  return [
    `VERDICT (confidence: ${v.confidence}. ${v.confidenceNote})`,
    ...v.teams.map((t) => `${t.team}: This season ${t.thisSeason}, Long term ${t.longTerm}, Overall ${t.overall}. ${t.summary}`),
    `This season winner: ${v.thisSeasonWinner}. Long term winner: ${v.longTermWinner}.`,
    'Reasons:',
    ...v.reasons.map((r) => `- ${r.text}`),
  ].join('\n');
}
