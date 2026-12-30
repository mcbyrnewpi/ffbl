// scripts/sync-players.ts
//
// The commissioner's Sync Players (src/server/mlb/sync.ts) from a laptop: refreshes every linked
// player's MLB profile, birthdate and name, and retires or unretires players by the shared rules.
// Step two of `npm run db:sync-mlb`, after match-mlb-ids.ts. Changes are logged with no actor.
//
//   npx tsx scripts/sync-players.ts
import 'dotenv/config';
import { prisma } from '@/lib/prisma';
import { syncPlayers } from '@/server/mlb/sync';

async function main() {
  console.log(`Syncing players on ${new URL(process.env.DATABASE_URL ?? '').hostname}…`);
  const started = Date.now();
  const r = await syncPlayers(null);
  console.log(`Updated ${r.updated} profiles in ${Math.round((Date.now() - started) / 1000)}s: ${r.retired} retired, ${r.unretired} back, ${r.missing} not found at MLB, ${r.failed} not reached.`);
  if (r.failed) process.exitCode = 1;
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
