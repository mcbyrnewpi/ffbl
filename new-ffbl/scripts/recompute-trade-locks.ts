// scripts/recompute-trade-locks.ts
//
// One-time repair: reset every player's and pick's `isTradeLocked` from the lock rule
// in src/server/trades/locks.ts. Before step 4d the routes set and cleared locks by
// hand and could strand them (PLAN T1–T4); since then the engine keeps them right,
// but old strays stay until a trade touches them. Safe to re-run: it only corrects
// the flag, and prints every change.
//
//   npx tsx scripts/recompute-trade-locks.ts [--dry-run] [--allow-remote-target]
import 'dotenv/config';
import { prisma } from '@/lib/prisma';
import { computeLocks, recomputeLocks } from '@/server/trades/locks';

const DRY_RUN = process.argv.includes('--dry-run');
const ALLOW_REMOTE = process.argv.includes('--allow-remote-target');

async function main() {
  const host = new URL(process.env.DATABASE_URL ?? '').hostname;
  if (!['localhost', '127.0.0.1'].includes(host) && !ALLOW_REMOTE) {
    throw new Error(`Target host is ${host}, not localhost. Pass --allow-remote-target if you mean it.`);
  }
  console.log(`Target: ${host}${DRY_RUN ? ' (dry run)' : ''}`);

  const now = new Date();
  const liveTrades = await prisma.trade.findMany({
    where: { status: 'PENDING', OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
    select: {
      status: true,
      expiresAt: true,
      assets: { select: { fromTeamId: true, playerId: true, draftPickId: true } },
      approvals: { select: { teamId: true, status: true, correspondingMoves: true } },
    },
  });
  const expected = computeLocks(liveTrades, now);

  const lockedPlayers = await prisma.player.findMany({ where: { isTradeLocked: true }, select: { id: true } });
  const lockedPicks = await prisma.draftPick.findMany({ where: { isTradeLocked: true }, select: { id: true } });
  const current = { players: new Set(lockedPlayers.map((p) => p.id)), picks: new Set(lockedPicks.map((p) => p.id)) };

  const diff = (want: Set<string>, have: Set<string>) => ({
    lock: [...want].filter((id) => !have.has(id)),
    unlock: [...have].filter((id) => !want.has(id)),
  });
  const players = diff(expected.players, current.players);
  const picks = diff(expected.picks, current.picks);

  const playerNames = new Map(
    (await prisma.player.findMany({ where: { id: { in: [...players.lock, ...players.unlock] } }, select: { id: true, firstName: true, lastName: true } }))
      .map((p) => [p.id, `${p.firstName} ${p.lastName}`]),
  );
  const pickNames = new Map(
    (await prisma.draftPick.findMany({
      where: { id: { in: [...picks.lock, ...picks.unlock] } },
      select: { id: true, year: true, round: true, originalOwner: { select: { name: true } }, currentOwner: { select: { name: true } } },
    })).map((p) => [p.id, `${p.year} R${p.round} (${p.originalOwner.name}), owned by ${p.currentOwner.name}`]),
  );

  console.log(`${liveTrades.length} live trade(s). Locked now: ${current.players.size} players, ${current.picks.size} picks. Should be: ${expected.players.size} players, ${expected.picks.size} picks.`);
  for (const id of players.lock) console.log(`  lock   player ${playerNames.get(id)}`);
  for (const id of players.unlock) console.log(`  unlock player ${playerNames.get(id)}`);
  for (const id of picks.lock) console.log(`  lock   pick   ${pickNames.get(id)}`);
  for (const id of picks.unlock) console.log(`  unlock pick   ${pickNames.get(id)}`);

  const changes = players.lock.length + players.unlock.length + picks.lock.length + picks.unlock.length;
  if (changes === 0) return console.log('Nothing to fix.');
  if (DRY_RUN) return console.log(`${changes} change(s) not applied (dry run).`);

  await prisma.$transaction((tx) =>
    recomputeLocks(tx, { playerIds: [...players.lock, ...players.unlock], pickIds: [...picks.lock, ...picks.unlock] }, now),
  );
  console.log(`Applied ${changes} change(s).`);
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
