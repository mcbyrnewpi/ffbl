// The moves window's logic, kept pure so it can be tested: what each choice means as
// corresponding moves, and the roster after the trade. It counts with the same code the
// server uses (server/trades/projection.ts, server/roster/limits.ts), so the window and the
// server can't disagree about the same roster.
import { checkLimits, countRoster, type LimitSettings, type RosterCounts } from '@/server/roster/limits';
import { projectRoster, type ProjectedPlayer } from '@/server/trades/projection';
import type { CorrespondingMoves } from '@/server/trades/schemas';

export type Level = 'MLB' | 'AAA' | 'AA' | 'A';
export const LEVELS: readonly Level[] = ['MLB', 'AAA', 'AA', 'A'];

/** What a team does with one of its own players: nothing, drop, move him, or activate him at a level. */
export type OwnChoice = '' | 'DROP' | `LEVEL:${Level}` | `ACTIVATE:${Level}`;
/** The level chosen for an incoming player; '' leaves him where he is. */
export type Placement = Level | '';

export type MovesSettings = LimitSettings & { enforceRosterLimits: boolean };

export function toMoves(own: Record<string, OwnChoice>, roster: ProjectedPlayer[], placements: Record<string, Placement>): CorrespondingMoves {
  const moves: CorrespondingMoves = { drops: [], levelChanges: [], statusChanges: [], placements: [] };
  const levelOf = new Map(roster.map((p) => [p.id, p.level]));
  for (const [playerId, choice] of Object.entries(own)) {
    if (choice === 'DROP') moves.drops.push(playerId);
    else if (choice.startsWith('LEVEL:')) moves.levelChanges.push({ playerId, newLevel: choice.slice(6) as Level });
    else if (choice.startsWith('ACTIVATE:')) {
      const level = choice.slice(9) as Level;
      if (levelOf.get(playerId) !== level) moves.levelChanges.push({ playerId, newLevel: level });
      moves.statusChanges.push({ playerId, newStatus: 'ACTIVE' });
    }
  }
  for (const [playerId, level] of Object.entries(placements)) {
    if (level) moves.placements.push({ playerId, level });
  }
  return moves;
}

/** The roster's counts after the trade and these moves, and every limit it would be over. */
export function rosterAfter(input: {
  roster: ProjectedPlayer[];
  incoming: ProjectedPlayer[];
  outgoingIds: string[];
  moves: CorrespondingMoves;
  settings: MovesSettings;
}): { counts: RosterCounts; over: string[] } {
  const counts = countRoster(projectRoster(input));
  return { counts, over: input.settings.enforceRosterLimits ? checkLimits(counts, input.settings) : [] };
}

/** Active incoming players still waiting for a level. Players arriving on a list keep their spot. */
export function missingPlacements(incoming: ProjectedPlayer[], placements: Record<string, Placement>): string[] {
  return incoming.filter((p) => p.status === 'ACTIVE' && !placements[p.id]).map((p) => p.id);
}

/**
 * Whether to show the moves window: always when an active player is coming in, so his
 * level is chosen on purpose, and otherwise only when the trade alone breaks a limit.
 */
export function needsMovesWindow(input: { roster: ProjectedPlayer[]; incoming: ProjectedPlayer[]; outgoingIds: string[]; settings: MovesSettings }): boolean {
  if (input.incoming.some((p) => p.status === 'ACTIVE')) return true;
  const none = { drops: [], levelChanges: [], statusChanges: [], placements: [] };
  return rosterAfter({ ...input, moves: none }).over.length > 0;
}

/** The window's choices that would produce these moves: to start from a team's earlier moves. */
export function choicesFromMoves(
  moves: CorrespondingMoves,
  roster: ProjectedPlayer[],
): { own: Record<string, OwnChoice>; placements: Record<string, Placement> } {
  const own: Record<string, OwnChoice> = {};
  const levelOf = new Map(roster.map((p) => [p.id, p.level]));
  const newLevel = new Map(moves.levelChanges.map((c) => [c.playerId, c.newLevel]));
  for (const id of moves.drops) own[id] = 'DROP';
  for (const { playerId, newLevel: level } of moves.levelChanges) own[playerId] = `LEVEL:${level}`;
  for (const { playerId, newStatus } of moves.statusChanges) {
    const level = (newLevel.get(playerId) ?? levelOf.get(playerId)) as Level | null | undefined;
    // The window only activates players; other status changes can't be shown, so they're left out.
    if (newStatus === 'ACTIVE' && level) own[playerId] = `ACTIVATE:${level}`;
  }
  const placements: Record<string, Placement> = Object.fromEntries(moves.placements.map((p) => [p.playerId, p.level]));
  return { own, placements };
}
