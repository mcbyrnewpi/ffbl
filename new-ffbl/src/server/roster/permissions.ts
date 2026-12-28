// Who may change a player through the roster menus (PLAN S3; owner, 2026-12-23). Any manager
// of a team, co-managers included, moves his own team's players: levels, lists, drops. He may
// claim a free agent only onto his own team, and link an MLB profile only for his own players
// and free agents, and only a first link: changing or removing one is the commissioner's call,
// since it's rare and the likeliest abuse. Moving a player to another team is a trade's job.
// After the compliance date rosters are frozen, apart from placing drafted players and linking
// (5b). The commissioner may do anything. Pure, so the rules are tested apart from the route.
import type { SeasonPhase } from '@prisma/client';
import type { Viewer } from '@/server/auth';
import { isCommish } from '@/server/roles';
import { FROZEN_MESSAGE, rostersFrozen } from '@/server/season/state';

type Spot = { teamId: string | null; level: string | null; status: string; mlbId: number | null };

/** Why `viewer` may not make this change, or null when he may. */
export function playerChangeRefusal(viewer: Viewer, player: Spot, next: Spot, phase?: SeasonPhase): string | null {
  if (isCommish(viewer)) return null;
  const movesSpot = next.teamId !== player.teamId || next.level !== player.level || next.status !== player.status;
  const links = next.mlbId !== player.mlbId;
  if (!movesSpot && !links) return null;
  if (!viewer.teamId) return 'Only team managers can change players.';

  if (movesSpot) {
    if (player.teamId === null) {
      if (next.teamId !== viewer.teamId) return 'You can only add free agents to your own team.';
    } else if (player.teamId !== viewer.teamId) {
      return "You can only move your own team's players.";
    } else if (next.teamId !== null && next.teamId !== viewer.teamId) {
      return 'Moving a player to another team takes a trade.';
    }
    // Giving an unplaced player (a draftee) his first level is placing him, not a move.
    const placing = player.level === null && next.level !== null && next.teamId === player.teamId && next.status === player.status;
    if (phase && rostersFrozen(phase) && !placing) return FROZEN_MESSAGE;
  }
  if (links && player.teamId !== null && player.teamId !== viewer.teamId) {
    return "You can only link your own team's players and free agents.";
  }
  if (links && player.mlbId !== null) return "Changing a player's MLB link is up to the commissioner.";
  return null;
}
