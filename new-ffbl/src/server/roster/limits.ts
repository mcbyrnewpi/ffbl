// One definition of roster limit counting (PLAN R2). Pure.
//
// A player counts toward a level only while ACTIVE. IL, IL-60 and NA are separate
// slot pools and never count toward a level.

export type RosterSlot = { level: string | null; status: string };

export type RosterCounts = {
  MLB: number;
  AAA: number;
  AA: number;
  A: number;
  IL: number;
  IL_60: number;
  NA: number;
};

export type LimitSettings = {
  mlbLimit: number;
  aaaLimit: number;
  aaLimit: number;
  aLimit: number;
  ilLimit: number;
  /** null means unlimited. */
  il60Limit: number | null;
  naLimit: number;
};

export function countRoster(players: RosterSlot[]): RosterCounts {
  const counts: RosterCounts = { MLB: 0, AAA: 0, AA: 0, A: 0, IL: 0, IL_60: 0, NA: 0 };
  for (const p of players) {
    if (p.status === 'ACTIVE') {
      if (p.level === 'MLB' || p.level === 'AAA' || p.level === 'AA' || p.level === 'A') counts[p.level] += 1;
    } else if (p.status === 'IL' || p.status === 'IL_60' || p.status === 'NA') {
      counts[p.status] += 1;
    }
  }
  return counts;
}

/** Every limit the roster is over. Empty means legal. Being exactly at a limit is legal. */
export function checkLimits(counts: RosterCounts, settings: LimitSettings): string[] {
  const checks: [keyof RosterCounts, number | null, string][] = [
    ['MLB', settings.mlbLimit, 'MLB'],
    ['AAA', settings.aaaLimit, 'AAA'],
    ['AA', settings.aaLimit, 'AA'],
    ['A', settings.aLimit, 'A'],
    ['IL', settings.ilLimit, 'IL'],
    ['IL_60', settings.il60Limit, '60-day IL'],
    ['NA', settings.naLimit, 'NA'],
  ];
  return checks
    .filter(([key, limit]) => limit !== null && counts[key] > limit)
    .map(([key, limit, label]) => `${label} is over its limit (${counts[key]}/${limit}).`);
}
