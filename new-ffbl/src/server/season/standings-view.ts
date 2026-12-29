// How the Standings page shows a season (owner, 2026-12-29): League (one list by season rank, as
// Yahoo does), Division (each division by place), and Final, in tiers, once every team has a final
// rank. Tier sizes are league settings; the names are placeholders the owner may change. Pure.

export type StandingsView = 'league' | 'division' | 'final';

export const TIER_LABELS = { playoffs: 'Playoffs', consolation: 'Consolation', bottom: 'Toilet Bowl', last: 'Last place' } as const;

type Ranked = { teamName: string; division: string | null; regularSeasonRank: number; finalRank: number | null };

export const hasFinal = (rows: Pick<Ranked, 'finalRank'>[]) => rows.length > 0 && rows.every((r) => r.finalRank !== null);

export function standingsView(requested: string | undefined, finalReady: boolean): StandingsView {
  if (requested === 'division') return 'division';
  if (requested === 'final' && finalReady) return 'final';
  return 'league';
}

export const leagueView = <T extends Ranked>(rows: T[]) => [...rows].sort((a, b) => a.regularSeasonRank - b.regularSeasonRank);

/** Each division's teams by place, divisions in the season's order (any others after, A–Z). */
export function divisionView<T extends Ranked>(rows: T[], order: string[]): { division: string; rows: { place: number; row: T }[] }[] {
  const groups = new Map<string, T[]>();
  for (const row of leagueView(rows)) {
    const division = row.division || 'Unassigned';
    groups.set(division, [...(groups.get(division) ?? []), row]);
  }
  const position = (d: string) => (order.includes(d) ? order.indexOf(d) : order.length);
  return [...groups.keys()]
    .sort((a, b) => position(a) - position(b) || a.localeCompare(b))
    .map((division) => ({ division, rows: groups.get(division)!.map((row, i) => ({ place: i + 1, row })) }));
}

/** The finish in tiers: the top three, the rest of the playoff teams, consolation, and the bottom. */
export function finalTiers<T extends Ranked>(rows: T[], sizes: { playoffTeams: number; consolationTeams: number }) {
  const byFinish = [...rows].sort((a, b) => a.finalRank! - b.finalRank!);
  const playoffTeams = byFinish.slice(0, sizes.playoffTeams);
  return {
    podium: playoffTeams.slice(0, 3),
    playoffs: playoffTeams.slice(3),
    consolation: byFinish.slice(sizes.playoffTeams, sizes.playoffTeams + sizes.consolationTeams),
    bottom: byFinish.slice(sizes.playoffTeams + sizes.consolationTeams),
    last: byFinish.at(-1) ?? null,
  };
}
