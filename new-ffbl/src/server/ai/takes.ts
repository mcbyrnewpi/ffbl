// The four takes on a completed trade (PLAN step 7). The prompts are the old ones, with longer TV scripts: step 9
// rewrites them from a structured verdict, keeping Seinfeld and Family Guy and revamping the
// other two (owner, 2026-12-30). Runs after the trade completes, and again on the commissioner's
// Retry, which fills in only the takes still missing.
import { prisma } from '@/lib/prisma';
import { notFound, conflict } from '@/server/http';
import { readAnalysis, TAKE_KEYS, type TakeKey, type TradeAnalysis } from './analysis';
import { overCap, runText } from './runs';

// v2 (owner, 2027-01-01): longer TV scripts; the old limits were there to fit Gemini.
export const TAKES_PROMPT_VERSION = 'takes-v2';

const PICK_SCALE = 'If draft picks are involved: 1st round = Top 100 prospect, 2nd round = Top 150, 3rd round = wild card, 4th/5th = organizational depth.';

export const TAKE_PROMPTS: Record<TakeKey, string> = {
  stathead: `You are a baseball stats nerd who relies entirely on advanced analytics, positional scarcity, regression, and immediate MLB impact. You despise "gut feel" and traditional scouting. Give a highly analytical but CONCISE breakdown (max 2 short paragraphs) of who won right now. Format using markdown. ${PICK_SCALE}`,
  scout: `You are a grizzled, old-school minor league scout. You only care about the 2-5 year championship window, projectable frames, and prospect rankings. Tell us which franchise set themselves up for a dynasty in 1 or 2 short paragraphs. Format using markdown. ${PICK_SCALE}`,
  familyGuy: `You are Stewie and Brian Griffin from Family Guy broadcasting a sports talk radio show. Write a script dialogue of 12 to 20 lines. Do not use the phrases "seismic shift," "shockwaves," or "fantasy landscape". Include a unique show title and hook. Stewie should ruthlessly insult Brian's intelligence and the managers' competence based on the specific players traded. Format using markdown.`,
  seinfeld: `You are writing a scene for the TV show Seinfeld reacting to this fantasy baseball trade. Write a script dialogue of 12 to 20 lines. Set the scene in a random iconic location (e.g., Jerry's apartment, Monk's Diner). Include 2 to 4 of the main characters. They should be arguing about the specific players and picks involved using their classic neuroses. Format using markdown.`,
};

type TradeForPrompt = {
  assets: {
    fromTeamId: string;
    toTeamId: string;
    player: { firstName: string; lastName: string; level: string | null; prospectRank: number | null; mlbRawData: unknown } | null;
    pickNameSnapshot?: string | null;
    draftPick: { year: number; round: number } | null;
  }[];
};

/** The trade as the prompts see it: one line per asset. */
export function tradeSummary(trade: TradeForPrompt, teamNames: Map<string, string>): string {
  const name = (id: string) => teamNames.get(id) ?? 'Unknown team';
  return trade.assets
    .map((a) => {
      if (a.player) {
        const age = (a.player.mlbRawData as { currentAge?: number } | null)?.currentAge ?? '??';
        return `Player: ${a.player.firstName} ${a.player.lastName} (Age: ${age}, Level: ${a.player.level ?? 'Unknown'}, Top 100 Rank: ${a.player.prospectRank || 'None'}) moved from ${name(a.fromTeamId)} to ${name(a.toTeamId)}.`;
      }
      // The proposal-time name says whose pick it is, so two firsts in one trade read as two.
      if (a.draftPick) return `Draft Pick: ${a.pickNameSnapshot ?? `${a.draftPick.year} Round ${a.draftPick.round}`} moved from ${name(a.fromTeamId)} to ${name(a.toTeamId)}.`;
      return 'Unknown';
    })
    .join('\n');
}

const save = (tradeId: string, analysis: TradeAnalysis) => prisma.trade.update({ where: { id: tradeId }, data: { aiAnalysis: analysis } });

/**
 * Write the takes for a completed trade. Automatic (`manual: false`): runs once, and not over the
 * monthly cap. The commissioner's run (`manual: true`) fills in whatever is missing, cap or not.
 */
export async function writeTradeTakes(tradeId: string, opts: { manual: boolean; now?: Date }): Promise<TradeAnalysis> {
  const now = opts.now ?? new Date();
  const trade = await prisma.trade.findUnique({
    where: { id: tradeId },
    select: {
      status: true,
      aiAnalysis: true,
      assets: {
        select: {
          fromTeamId: true,
          toTeamId: true,
          pickNameSnapshot: true,
          player: { select: { firstName: true, lastName: true, level: true, prospectRank: true, mlbRawData: true } },
          draftPick: { select: { year: true, round: true } },
        },
      },
    },
  });
  if (!trade) throw notFound('Trade not found.');
  if (trade.status !== 'PROCESSED') throw conflict('Only a completed trade gets takes.');

  const existing = readAnalysis(trade.aiAnalysis);
  if (!opts.manual && existing) return existing;
  const takes = { ...existing?.takes };
  const missing = TAKE_KEYS.filter((k) => !takes[k]);
  if (missing.length === 0) return existing!;

  if (!opts.manual && (await overCap(now))) {
    const skipped: TradeAnalysis = { status: 'FAILED', reason: 'OVER_CAP', takes, startedAt: now.toISOString() };
    await save(tradeId, skipped);
    return skipped;
  }

  await save(tradeId, { status: 'PENDING', takes, startedAt: now.toISOString() });

  const teamIds = [...new Set(trade.assets.flatMap((a) => [a.fromTeamId, a.toTeamId]))];
  const teams = await prisma.team.findMany({ where: { id: { in: teamIds } }, select: { id: true, name: true } });
  const prompt = `Analyze this trade:\n\n${tradeSummary(trade, new Map(teams.map((t) => [t.id, t.name])))}`;

  const written = await Promise.all(
    missing.map(
      async (key) => [key, await runText({ job: 'takes', kind: 'TAKE', label: key, tradeId, promptVersion: TAKES_PROMPT_VERSION, system: TAKE_PROMPTS[key], prompt })] as const,
    ),
  );
  for (const [key, text] of written) if (text) takes[key] = text;

  const complete = TAKE_KEYS.every((k) => takes[k]);
  const analysis: TradeAnalysis = complete
    ? { status: 'READY', takes, startedAt: now.toISOString(), generatedAt: new Date().toISOString() }
    : { status: 'FAILED', reason: 'ERROR', takes, startedAt: now.toISOString() };
  await save(tradeId, analysis);
  return analysis;
}
