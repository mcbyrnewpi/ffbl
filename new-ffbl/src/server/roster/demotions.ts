// The rulebook's Promotion & Demotion rules (PLAN R4). Pure.
//
// - Demotion limit: a player may be demoted from MLB to the minors at most 5 times
//   per season by the team that holds him.
// - 10-day rule: after an MLB → minors demotion, he can't return to MLB for 10 days.
//
// Both count only since the player's latest arrival on the team (add, trade or
// draft): a trade resets them. Placing an incoming player is never a demotion.

import { isMlbDemotion } from './moves';

export const MAX_DEMOTIONS_PER_SEASON = 5;
export const DAYS_BEFORE_RETURN = 10;
const DAY_MS = 24 * 60 * 60 * 1000;

export type MoveRecord = {
  type: string; // MoveType or TransType
  teamId: string;
  fromLevel: string | null;
  toLevel: string | null;
  at: Date;
};

export type ProposedMove = { teamId: string; fromLevel: string | null; toLevel: string | null };

const ARRIVALS = new Set(['ADD', 'TRADE', 'DRAFT']);

/** The start of the window the rules count over: the later of season start and latest arrival. */
function countingWindowStart(history: MoveRecord[], teamId: string, seasonStart: Date): Date {
  const arrivals = history.filter((m) => m.teamId === teamId && ARRIVALS.has(m.type)).map((m) => m.at.getTime());
  return new Date(Math.max(seasonStart.getTime(), ...arrivals));
}

export type DemotionCheck = { ok: true } | { ok: false; reason: string };

export function checkDemotionRules(
  history: MoveRecord[],
  move: ProposedMove,
  asOf: Date,
  seasonStart: Date
): DemotionCheck {
  const since = countingWindowStart(history, move.teamId, seasonStart);
  const demotionsSince = history.filter(
    (m) => m.teamId === move.teamId && m.type === 'DEMOTE' && isMlbDemotion(m.fromLevel, m.toLevel) && m.at >= since
  );

  if (isMlbDemotion(move.fromLevel, move.toLevel) && demotionsSince.length >= MAX_DEMOTIONS_PER_SEASON) {
    return {
      ok: false,
      reason: `Already demoted from MLB ${demotionsSince.length} times this season; the limit is ${MAX_DEMOTIONS_PER_SEASON}.`,
    };
  }

  const returningToMlb = move.toLevel === 'MLB' && move.fromLevel !== null && move.fromLevel !== 'MLB';
  if (returningToMlb && demotionsSince.length > 0) {
    const last = demotionsSince.reduce((a, b) => (a.at > b.at ? a : b));
    const eligibleAt = new Date(last.at.getTime() + DAYS_BEFORE_RETURN * DAY_MS);
    if (asOf < eligibleAt) {
      return {
        ok: false,
        reason: `Demoted from MLB on ${last.at.toISOString().slice(0, 10)}; can't return to MLB until ${eligibleAt.toISOString().slice(0, 10)}.`,
      };
    }
  }

  return { ok: true };
}
