// Saving a season's standings from the Commish Center (PLAN RH11). The rules are in standings.ts.
import { prisma } from '@/lib/prisma';
import { isCommish, type Viewer } from '@/server/auth';
import { badRequest, forbidden } from '@/server/http';
import { ensureSeason } from './load';
import { rankProblems, winPct, type StandingInput } from './standings';

/** Commissioner only. All or nothing: repeated or missing ranks save nothing. */
export async function saveStandings(viewer: Viewer, input: { year: number; rows: StandingInput[] }) {
  if (!isCommish(viewer)) throw forbidden('Only the commissioner can edit standings.');
  const problems = rankProblems(input.rows);
  if (problems.length) throw badRequest(problems.join(' '));
  await prisma.$transaction(async (tx) => {
    await ensureSeason(tx, input.year);
    for (const r of input.rows) {
      const data = {
        teamName: r.teamName,
        division: r.division || null,
        wins: r.wins,
        losses: r.losses,
        ties: r.ties,
        pct: winPct(r),
        regularSeasonRank: r.regularSeasonRank!,
        finalRank: r.finalRank,
        isPlayoffTeam: r.isPlayoffTeam,
      };
      await tx.seasonStanding.upsert({ where: { year_teamId: { year: input.year, teamId: r.teamId } }, update: data, create: { year: input.year, teamId: r.teamId, ...data } });
    }
  });
}
