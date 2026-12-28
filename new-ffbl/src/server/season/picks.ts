// Creating draft picks: one per team per round for a year (LeagueSettings.draftRounds). The unique
// rule on DraftPick (year, round, original owner) makes it safe to run again: it only adds what's
// missing, never removes (PLAN DB4). Used by the commissioner's Generate button and by End season.
import { prisma } from '@/lib/prisma';
import { ensureSeason } from './load';

type Db = Parameters<Parameters<typeof prisma.$transaction>[0]>[0] | typeof prisma;

/** Returns how many picks were added. */
export async function generatePicks(db: Db, year: number): Promise<number> {
  await ensureSeason(db, year);
  const teams = await db.team.findMany({ select: { id: true } });
  const settings = await db.leagueSettings.findUnique({ where: { id: 1 }, select: { draftRounds: true } });
  const rounds = Array.from({ length: settings?.draftRounds ?? 5 }, (_, i) => i + 1);
  const { count } = await db.draftPick.createMany({
    data: teams.flatMap((team) => rounds.map((round) => ({ year, round, originalOwnerId: team.id, currentOwnerId: team.id }))),
    skipDuplicates: true,
  });
  return count;
}

/** The years that should have picks: the active season's draft and `futureDraftYears` after it. */
export const pickYears = (activeSeason: number, futureDraftYears: number) => Array.from({ length: futureDraftYears + 1 }, (_, i) => activeSeason + i);
