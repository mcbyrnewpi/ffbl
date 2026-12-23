// Corresponding moves: the drops, level changes and status changes a team commits to so
// a trade leaves its roster legal, plus a level for each player it receives (4e). They are
// checked when a team commits them (propose or approve) and again for every team at
// execution, because an offer can sit for days and ages, stats and rosters change
// underneath it (PLAN S2, R5).
import type { Level, Prisma, Status, TransType } from '@prisma/client';
import { checkLevelEligibility, isMinorLevel } from '@/server/roster/eligibility';
import { classifyMove } from '@/server/roster/moves';
import { eligibilityFactsFromPlayer } from '@/server/roster/stats';
import { logTransaction } from '@/server/transactions/log';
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

const nameOf = (p: MovePlayer) => `${p.firstName} ${p.lastName}`;

/** Pure: the first problem with a team's moves, or null when they are all legal. */
export function checkMoves(input: {
  teamId: string;
  moves: CorrespondingMoves;
  /** Every player of the team's own that the moves mention, as stored now. */
  players: MovePlayer[];
  /** Players the team receives in this trade, as stored now (still on their old team). */
  incoming?: MovePlayer[];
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
    const name = nameOf(player);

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
    const level = newLevel.get(id) ?? player.level;
    const changesLevel = level !== player.level;
    const activates = newStatus.get(id) === 'ACTIVE' && ['IL', 'IL_60', 'NA'].includes(player.status);
    if (activates && level === null) return `Choose a level to activate ${name} at.`;
    if (level && isMinorLevel(level) && (changesLevel || activates)) {
      const result = checkLevelEligibility(eligibilityFactsFromPlayer(player), level, now);
      if (!result.ok) {
        return `${name} can't ${changesLevel ? `move to ${level}` : `be activated at ${level}`}: ${result.reason}`;
      }
    }
  }
  return checkIncoming(moves, input.incoming ?? [], now);
}

/**
 * Every player the team receives goes somewhere he's eligible for on the day (R5: being
 * traded is a transaction, so grandfathering ends). An active player keeps his level unless
 * placed elsewhere, so he needs a placement when that level is no longer legal or he has
 * none. A player on the IL or NA list keeps his spot, and activating him later re-checks.
 */
function checkIncoming(moves: CorrespondingMoves, incoming: MovePlayer[], now: Date): string | null {
  const byId = new Map(incoming.map((p) => [p.id, p]));
  const placed = new Map<string, string>();
  for (const { playerId, level } of moves.placements) {
    const player = byId.get(playerId);
    if (!player) return "A player you've chosen a level for isn't coming to your team in this trade.";
    if (placed.has(playerId)) return `${nameOf(player)} has more than one level chosen. Pick one.`;
    placed.set(playerId, level);
  }

  for (const player of incoming) {
    const name = nameOf(player);
    const placement = placed.get(player.id);
    const active = player.status === 'ACTIVE';
    if (!placement && !active) continue;

    const level = placement ?? player.level;
    if (!level) return `Choose a level for ${name}.`;
    const result = checkLevelEligibility(eligibilityFactsFromPlayer(player), level, now);
    if (!result.ok) {
      return placement
        ? `${name} can't be placed at ${level}: ${result.reason}`
        : `${name} can't stay at ${level}: ${result.reason} Choose another level for him.`;
    }
  }
  return null;
}

/** Load the players a team's moves mention, and the ones it receives, and check them. */
export async function findMoveProblem(
  tx: Prisma.TransactionClient,
  input: {
    teamId: string;
    moves: CorrespondingMoves;
    tradedPlayerIds: ReadonlySet<string>;
    /** Players this team receives in the trade. */
    incomingPlayerIds: readonly string[];
    now: Date;
  },
): Promise<string | null> {
  const ownIds = [...new Set(movePlayerIds(input.moves))];
  const incomingIds = [...new Set(input.incomingPlayerIds)];
  if (ownIds.length === 0 && incomingIds.length === 0 && input.moves.placements.length === 0) return null;
  const rows = await tx.player.findMany({ where: { id: { in: [...ownIds, ...incomingIds] } }, select: movePlayerSelect });
  return checkMoves({
    ...input,
    players: rows.filter((p) => ownIds.includes(p.id)),
    incoming: rows.filter((p) => incomingIds.includes(p.id)),
  });
}

/** The trade a team's moves belong to, and who approved them for the team. */
export type MovesContext = { tradeId: string; actorUserId: string | null };

/** Apply a team's moves and log each one. Check them first: this doesn't. */
export async function applyMoves(tx: Prisma.TransactionClient, teamId: string, moves: CorrespondingMoves, now: Date, ctx: MovesContext) {
  const spotOf = (playerId: string) => tx.player.findUniqueOrThrow({ where: { id: playerId }, select: { teamId: true, level: true, status: true } });
  type Spot = { teamId: string | null; level: Level | null; status: Status };
  const log = (playerId: string, type: TransType | null, before: Spot, after: Spot, details: string) =>
    type ? logTransaction(tx, { type, playerId, teamId, ...ctx, from: before, to: after, details }) : null;

  for (const playerId of moves.drops) {
    const before = await spotOf(playerId);
    await tx.player.update({ where: { id: playerId }, data: { teamId: null, il60UnlockDate: null } });
    await log(playerId, 'DROP', before, { ...before, teamId: null }, 'Dropped as corresponding move for trade execution.');
  }

  for (const { playerId, newLevel } of moves.levelChanges) {
    const before = await spotOf(playerId);
    if (before.level === newLevel) continue;
    await tx.player.update({ where: { id: playerId }, data: { level: newLevel } });
    const after = { ...before, level: newLevel };
    const details = before.level ? `Moved from ${before.level} to ${newLevel} as a corresponding move for trade.` : `Placed at ${newLevel} as a corresponding move for trade.`;
    await log(playerId, classifyMove(before, after), before, after, details);
  }

  for (const { playerId, newStatus } of moves.statusChanges) {
    const before = await spotOf(playerId);
    if (before.status === newStatus) continue;
    await tx.player.update({
      where: { id: playerId },
      data: { status: newStatus, il60UnlockDate: newStatus === 'IL_60' ? il60UnlockDate(now) : null },
    });
    const after = { ...before, status: newStatus };
    await log(playerId, classifyMove(before, after), before, after, `Status changed from ${before.status} to ${newStatus} as a corresponding move for trade.`);
  }
}

/**
 * Give each incoming player his chosen level, once he's on the team. Logged as PLACE, never
 * a promotion or demotion (R4), and only when his level changes: the trade entry covers the rest.
 */
export async function applyPlacements(tx: Prisma.TransactionClient, teamId: string, moves: CorrespondingMoves, ctx: MovesContext) {
  for (const { playerId, level } of moves.placements) {
    const before = await tx.player.findUniqueOrThrow({ where: { id: playerId }, select: { teamId: true, level: true, status: true } });
    if (before.level === level) continue;
    await tx.player.update({ where: { id: playerId }, data: { level } });
    await logTransaction(tx, {
      type: 'PLACE',
      playerId,
      teamId,
      ...ctx,
      from: before,
      to: { ...before, level },
      details: before.level ? `Placed at ${level} after the trade (was ${before.level}).` : `Placed at ${level} after the trade.`,
    });
  }
}
