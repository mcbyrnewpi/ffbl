// src/lib/roster-rules.ts
// Compatibility wrapper. The rules live in src/server/roster/eligibility.ts; callers
// move onto it directly in step 5.

import { checkLevelEligibility } from '@/server/roster/eligibility';
import { eligibilityFactsFromPlayer } from '@/server/roster/stats';

type PlayerLike = { mlbId?: number | null; birthdate?: Date | string | null; mlbRawData?: unknown };

/**
 * Is `player` eligible for `targetLevel` on `asOf` (default: now)?
 * Only the player being moved is checked: players already at a level are
 * grandfathered until their next transaction (PLAN R5).
 */
export const checkMinorLeagueEligibility = (
  player: PlayerLike,
  targetLevel: string,
  asOf: Date = new Date()
): { isEligible: boolean; reason?: string } => {
  const result = checkLevelEligibility(eligibilityFactsFromPlayer(player), targetLevel, asOf);
  return result.ok ? { isEligible: true } : { isEligible: false, reason: result.reason };
};
