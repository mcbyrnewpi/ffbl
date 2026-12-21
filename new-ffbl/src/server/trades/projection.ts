// A team's roster as it would be after a trade and its corresponding moves, for counting
// against the roster limits. Pure, so the moves window and the engine count the same way.
import type { RosterSlot } from '@/server/roster/limits';
import type { CorrespondingMoves } from './schemas';

export type ProjectedPlayer = { id: string; level: string | null; status: string };

export function projectRoster(input: {
  /** The team's players now. */
  roster: ProjectedPlayer[];
  /** Players the team receives, as they are now on their old team. */
  incoming: ProjectedPlayer[];
  /** The team's players leaving in the trade. */
  outgoingIds: string[];
  moves: CorrespondingMoves;
}): RosterSlot[] {
  const { moves } = input;
  const leaving = new Set([...input.outgoingIds, ...moves.drops]);
  const newLevel = new Map<string, string>([
    ...moves.levelChanges.map((c) => [c.playerId, c.newLevel] as const),
    ...moves.placements.map((p) => [p.playerId, p.level] as const),
  ]);
  const newStatus = new Map(moves.statusChanges.map((c) => [c.playerId, c.newStatus]));

  return [...input.roster, ...input.incoming]
    .filter((p) => !leaving.has(p.id))
    .map((p) => ({ level: newLevel.get(p.id) ?? p.level, status: newStatus.get(p.id) ?? p.status }));
}
