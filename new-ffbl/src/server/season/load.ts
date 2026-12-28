// Loading league state from the database. The rules are in state.ts.
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { leagueState, type LeagueState, type SettingsFields } from './state';

type Db = Prisma.TransactionClient | typeof prisma;

const DEFAULT_SETTINGS: SettingsFields = { activeSeason: null, currentSeason: new Date().getFullYear(), tradeDeadline: null, isDraftOpen: false, enforceRosterLimits: true };

export async function loadLeagueState(db: Db = prisma): Promise<LeagueState> {
  const settings = await db.leagueSettings.findUnique({ where: { id: 1 }, include: { activeSeasonRow: true } });
  return leagueState(settings ?? DEFAULT_SETTINGS, settings?.activeSeasonRow ?? null);
}

/** The Season row for a year, created with placeholder results if it doesn't exist yet. */
export function ensureSeason(db: Db, year: number) {
  return db.season.upsert({
    where: { year },
    update: {},
    create: { year, ffblChampion: 'TBD', playoffMvp: 'TBD', regularSeasonBest: 'TBD', mlbMvp: 'TBD', mlbCyYoung: 'TBD', mlbRoy: 'TBD' },
  });
}
