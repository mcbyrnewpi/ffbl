// scripts/backfill-active-season.ts
//
// One-time step for 5b.1: give the league an active season. Before 5b, LeagueSettings.currentSeason
// was the season that had just finished and the draft was currentSeason + 1; now the league is *in*
// a season (LeagueSettings.activeSeason) whose phase and trade deadline live on its Season row, and
// that season's draft comes before its regular season. So the default is currentSeason + 1, in the
// offseason. The old trade deadline is carried over only if it's still ahead (a past one belonged
// to the season that finished). Does nothing if an active season is already set.
//
//   npx tsx scripts/backfill-active-season.ts [--dry-run] [--season=2027] [--phase=OFFSEASON] [--allow-remote-target]
import 'dotenv/config';
import type { SeasonPhase } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { ensureSeason } from '@/server/season/load';

const DRY_RUN = process.argv.includes('--dry-run');
const ALLOW_REMOTE = process.argv.includes('--allow-remote-target');
const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1];
const PHASES: SeasonPhase[] = ['OFFSEASON', 'POST_COMPLIANCE', 'REGULAR_SEASON'];

async function main() {
  const host = new URL(process.env.DATABASE_URL ?? '').hostname;
  if (!['localhost', '127.0.0.1'].includes(host) && !ALLOW_REMOTE) {
    throw new Error(`Target host is ${host}, not localhost. Pass --allow-remote-target if you mean it.`);
  }
  console.log(`Target: ${host}${DRY_RUN ? ' (dry run)' : ''}`);

  const settings = await prisma.leagueSettings.findUnique({ where: { id: 1 } });
  if (!settings) throw new Error('No LeagueSettings row. Open the Commish Center once to create it.');
  if (settings.activeSeason !== null) {
    console.log(`Already done: the active season is ${settings.activeSeason}. Nothing to change.`);
    return;
  }

  const year = Number(arg('season') ?? settings.currentSeason + 1);
  const phase = (arg('phase') ?? 'OFFSEASON') as SeasonPhase;
  if (!Number.isInteger(year) || year < 2000) throw new Error(`Bad --season: ${arg('season')}`);
  if (!PHASES.includes(phase)) throw new Error(`Bad --phase: ${phase}. Use one of ${PHASES.join(', ')}.`);

  const old = settings.tradeDeadline;
  const carry = old && old > new Date() ? old : null;
  console.log(`currentSeason was ${settings.currentSeason}; the active season becomes ${year}, phase ${phase}.`);
  console.log(
    old ? (carry ? `Trade deadline ${old.toISOString()} carried over.` : `Old trade deadline ${old.toISOString()} has passed: not carried over.`) : 'No trade deadline was set.',
  );
  if (DRY_RUN) return;

  await prisma.$transaction(async (tx) => {
    await ensureSeason(tx, year);
    await tx.season.update({ where: { year }, data: { phase, ...(carry ? { tradeDeadline: carry } : {}) } });
    await tx.leagueSettings.update({ where: { id: 1 }, data: { activeSeason: year } });
  });
  console.log('Done.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
