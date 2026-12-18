// Decide what kind of transaction a roster change is (PLAN R3). Pure.

export type PlayerSpot = { teamId: string | null; level: string | null; status: string };

export type MoveType =
  | 'ADD'
  | 'DROP'
  | 'TRADE'
  | 'PROMOTE'
  | 'DEMOTE'
  /** First placement at a level after arriving (draft, legacy strays). Never a promote or demote. */
  | 'PLACE'
  | 'PLACE_ON_IL'
  | 'ACTIVATE_FROM_IL'
  | 'PLACE_ON_IL_60'
  | 'ACTIVATE_FROM_IL_60'
  | 'PLACE_ON_NA'
  | 'ACTIVATE_FROM_NA'
  | 'RETIRE'
  | 'UNRETIRE';

/** Highest first. A lower index is a higher level. */
export const LEVEL_ORDER = ['MLB', 'AAA', 'AA', 'A'] as const;

const levelRank = (level: string | null): number => (level ? LEVEL_ORDER.indexOf(level as (typeof LEVEL_ORDER)[number]) : -1);

const STATUS_PLACE: Record<string, MoveType> = {
  IL: 'PLACE_ON_IL',
  IL_60: 'PLACE_ON_IL_60',
  NA: 'PLACE_ON_NA',
  RETIRED: 'RETIRE',
};
const STATUS_ACTIVATE: Record<string, MoveType> = {
  IL: 'ACTIVATE_FROM_IL',
  IL_60: 'ACTIVATE_FROM_IL_60',
  NA: 'ACTIVATE_FROM_NA',
  RETIRED: 'UNRETIRE',
};

/**
 * Classify a change from `before` to `after`. Order of precedence: team change,
 * then status change, then level change. Returns null when nothing changed.
 */
export function classifyMove(before: PlayerSpot, after: PlayerSpot): MoveType | null {
  if (before.teamId !== after.teamId) {
    if (before.teamId === null) return 'ADD';
    if (after.teamId === null) return 'DROP';
    return 'TRADE';
  }

  if (before.status !== after.status) {
    if (after.status === 'ACTIVE') return STATUS_ACTIVATE[before.status] ?? null;
    return STATUS_PLACE[after.status] ?? null;
  }

  if (before.level !== after.level && after.level !== null) {
    if (before.level === null) return 'PLACE';
    return levelRank(after.level) < levelRank(before.level) ? 'PROMOTE' : 'DEMOTE';
  }

  return null;
}

/** An MLB → minor league move: the kind the demotion limit and 10-day rule count. */
export const isMlbDemotion = (fromLevel: string | null, toLevel: string | null): boolean =>
  fromLevel === 'MLB' && (toLevel === 'AAA' || toLevel === 'AA' || toLevel === 'A');
