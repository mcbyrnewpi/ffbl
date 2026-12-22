// What the roster menus offer for one player, kept pure so it can be tested. The levels come
// from /api/players/level-options, the same rules the players route enforces. Levels a player
// isn't eligible for are left out: these are small popup menus, often on a phone. The trade
// moves window has the room to show them with the reasons.
import type { Level, LevelOption } from '@/server/roster/eligibility';

const LEVELS: readonly Level[] = ['MLB', 'AAA', 'AA', 'A'];

/**
 * How the player comes back to the active roster: he's already on it, he returns to his own
 * level, or the manager has to pick a level because he has none or can't return to his own.
 */
export type Activation = 'none' | 'at-level' | 'choose-level';

/** The levels a player may go to. With no options (they failed to load), all of them: the server still checks. */
export function legalLevels(options: LevelOption[] | undefined): Level[] {
  return LEVELS.filter((level) => !options || options.some((o) => o.level === level && o.ok));
}

export function manageChoices(
  player: { level: string | null; status: string },
  options: LevelOption[] | undefined,
): { levels: Level[]; activate: Activation } {
  const legal = legalLevels(options);
  const others = legal.filter((level) => level !== player.level);
  if (player.status === 'ACTIVE') return { levels: others, activate: 'none' };

  // Coming off a list is a transaction, so his own level is checked again (R5).
  return { levels: others, activate: legal.some((level) => level === player.level) ? 'at-level' : 'choose-level' };
}
