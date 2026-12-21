// Corresponding moves: the drops, level changes and status changes a team commits to so
// a trade leaves its roster legal. They are checked when a team commits them (propose or
// approve) and again for every team at execution, because an offer can sit for days and
// ages, stats and rosters change underneath it (PLAN S2).
import type { Prisma } from '@prisma/client';
import { checkLevelEligibility, isMinorLevel } from '@/server/roster/eligibility';
import { classifyMove, type PlayerSpot } from '@/server/roster/moves';
import { eligibilityFactsFromPlayer } from '@/server/roster/stats';
import { movePlayerIds, type CorrespondingMoves } from './schemas';

const IL60_DAYS = 60;
const DAY_MS = 24 * 60 * 60 * 1000;

/** The first moment a player placed on the 60-day IL at `placedAt` can come off it. */
export const il60UnlockDate = (placedAt: Date) => new Date(placedAt.getTime() + IL60_DAYS * DAY_MS);

const movePlayerSelect = {
  id: true,
  firstName: true,
  lastName: true,
  teamId: true,
  level: true,
  status: true,
  il60UnlockDate: true,
  mlbId: true,
  birthdate: true,
  mlbRawData: true,
} satisfies Prisma.PlayerSelect;
export type MovePlayer = Prisma.PlayerGetPayload<{ select: typeof movePlayerSelect }>;

const hasDuplicates = (ids: string[]) => new Set(ids).size !== ids.length;

const formatDate = (d: Date) =>
  d.toLocaleDateString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', year: 'numeric' });

/** Pure: the first problem with a team's moves, or null when they are all legal. */
export function checkMoves(input: {
  teamId: string;
  moves: CorrespondingMoves;
  /** Every player the moves mention, as stored now. */
  players: MovePlayer[];
  /** Players changing hands in this trade, in either direction. */
  tradedPlayerIds: ReadonlySet<string>;
  now: Date;
}): string | null {
  const { teamId, moves, tradedPlayerIds, now } = input;
  const byId = new Map(input.players.map((p) => [p.id, p]));
  const drops = new Set(moves.drops);
  const newLevel = new Map(moves.levelChanges.map((c) => [c.playerId, c.newLevel]));
  const newStatus = new Map(moves.statusChanges.map((c) => [c.playerId, c.newStatus]));

  for (const id of new Set(movePlayerIds(moves))) {
    const player = byId.get(id);
    if (!player) return 'A player in the corresponding moves does not exist.';
    const name = `${player.firstName} ${player.lastName}`;

    if (tradedPlayerIds.has(id)) return `${name} is part of this trade, so can't also be in the corresponding moves.`;
    if (player.teamId !== teamId) return `${name} is not on the roster of the team making the move.`;
    // One level change plus one status change is fine: activate a player and send him down.
    if (
      (drops.has(id) && (newLevel.has(id) || newStatus.has(id))) ||
      [moves.drops, moves.levelChanges.map((c) => c.playerId), moves.statusChanges.map((c) => c.playerId)].some((ids) =>
        hasDuplicates(ids.filter((x) => x === id)),
      )
    ) {
      return `${name} has more than one corresponding move. Pick one.`;
    }

    // A drop is always legal: no eligibility to check, and it's the one way off the 60-day IL early.
    if (drops.has(id)) continue;

    if (player.status === 'IL_60' && player.il60UnlockDate && now < player.il60UnlockDate) {
      return `${name} is on the 60-day IL until ${formatDate(player.il60UnlockDate)} and can only be dropped.`;
    }
    if (newLevel.has(id) && player.level === null) {
      return `${name} has no roster level yet. Assign a level on the team page first.`;
    }

    const level = newLevel.get(id) ?? player.level;
    const changesLevel = level !== player.level;
    const activates = newStatus.get(id) === 'ACTIVE' && ['IL', 'IL_60', 'NA'].includes(player.status);
    if (level && isMinorLevel(level) && (changesLevel || activates)) {
      const result = checkLevelEligibility(eligibilityFactsFromPlayer(player), level, now);
      if (!result.ok) {
        return `${name} can't ${changesLevel ? `move to ${level}` : `be activated at ${level}`}: ${result.reason}`;
      }
    }
  }
  return null;
}

/** Load the players a team's moves mention and check them. */
export async function findMoveProblem(
  tx: Prisma.TransactionClient,
  input: { teamId: string; moves: CorrespondingMoves; tradedPlayerIds: ReadonlySet<string>; now: Date },
): Promise<string | null> {
  const ids = [...new Set(movePlayerIds(input.moves))];
  if (ids.length === 0) return null;
  const players = await tx.player.findMany({ where: { id: { in: ids } }, select: movePlayerSelect });
  return checkMoves({ ...input, players });
}

/** Apply a team's moves and log each one. Check them first: this doesn't. */
export async function applyMoves(tx: Prisma.TransactionClient, teamId: string, moves: CorrespondingMoves, now: Date) {
  for (const playerId of moves.drops) {
    await tx.player.update({ where: { id: playerId }, data: { teamId: null, il60UnlockDate: null } });
    await tx.transaction.create({
      data: { type: 'DROP', playerId, teamId, details: 'Dropped as corresponding move for trade execution.' },
    });
  }

  const log = async (playerId: string, before: PlayerSpot, after: PlayerSpot, details: string) => {
    const type = classifyMove(before, after);
    // PLACE has no transaction type yet, and checkMoves refuses players with no level.
    if (type && type !== 'PLACE') await tx.transaction.create({ data: { type, playerId, teamId, details } });
  };
  const spotOf = (playerId: string) =>
    tx.player.findUniqueOrThrow({ where: { id: playerId }, select: { teamId: true, level: true, status: true } });

  for (const { playerId, newLevel } of moves.levelChanges) {
    const before = await spotOf(playerId);
    if (before.level === newLevel) continue;
    await tx.player.update({ where: { id: playerId }, data: { level: newLevel } });
    await log(playerId, before, { ...before, level: newLevel }, `Moved from ${before.level} to ${newLevel} as a corresponding move for trade.`);
  }

  for (const { playerId, newStatus } of moves.statusChanges) {
    const before = await spotOf(playerId);
    if (before.status === newStatus) continue;
    await tx.player.update({
      where: { id: playerId },
      data: { status: newStatus, il60UnlockDate: newStatus === 'IL_60' ? il60UnlockDate(now) : null },
    });
    await log(playerId, before, { ...before, status: newStatus }, `Status changed from ${before.status} to ${newStatus} as a corresponding move for trade.`);
  }
}
