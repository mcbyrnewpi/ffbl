// The rules for a season's standings (PLAN RH11). Each team has a season rank (after the regular
// season) and, once the playoffs are done, a final rank. The draft is ordered from the final
// ranks when every team has one. Pure: saving is in standings-save.ts.

export type StandingInput = {
  teamId: string;
  teamName: string;
  division: string | null;
  wins: number;
  losses: number;
  ties: number;
  regularSeasonRank: number | null;
  finalRank: number | null;
  isPlayoffTeam: boolean;
};

export const winPct = (r: { wins: number; losses: number; ties: number }) => {
  const games = r.wins + r.losses + r.ties;
  return games > 0 ? (r.wins + r.ties * 0.5) / games : 0;
};

const names = (list: string[]) => (list.length <= 2 ? list.join(' and ') : `${list.slice(0, -1).join(', ')}, and ${list[list.length - 1]}`);

function problemsFor(rows: StandingInput[], key: 'regularSeasonRank' | 'finalRank', label: string, optional: boolean): string[] {
  const n = rows.length;
  const given = rows.filter((r) => r[key] !== null);
  if (optional && given.length === 0) return [];
  const inRange = given.every((r) => Number.isInteger(r[key]) && r[key]! >= 1 && r[key]! <= n);
  if (given.length !== n || !inRange) return [`Give every team ${label === 'Season' ? 'a season' : 'a final'} rank from 1 to ${n}${optional ? ', or leave them all blank' : ''}.`];
  const byRank = new Map<number, string[]>();
  for (const r of rows) byRank.set(r[key]!, [...(byRank.get(r[key]!) ?? []), r.teamName]);
  return [...byRank.entries()]
    .filter(([, teams]) => teams.length > 1)
    .sort(([a], [b]) => a - b)
    .map(([rank, teams]) => `${label} rank ${rank} is used more than once: ${names(teams)}.`);
}

/** Why these standings can't be saved; empty when they can. */
export const rankProblems = (rows: StandingInput[]) => [...problemsFor(rows, 'regularSeasonRank', 'Season', false), ...problemsFor(rows, 'finalRank', 'Final', true)];

/**
 * Season ranks by win %, then wins, then fewer losses. Teams still level after that are listed in
 * `ties` for the commissioner to settle (head-to-head isn't in the data).
 */
export function autoRank(rows: StandingInput[]): { rows: StandingInput[]; ties: string[][] } {
  const key = (r: StandingInput) => [winPct(r), r.wins, -r.losses];
  const compare = (a: StandingInput, b: StandingInput) => {
    const [x, y] = [key(a), key(b)];
    for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return y[i] - x[i];
    return 0;
  };
  const sorted = [...rows].sort((a, b) => compare(a, b) || a.teamName.localeCompare(b.teamName));
  const ties: string[][] = [];
  for (let i = 0; i < sorted.length; ) {
    let j = i + 1;
    while (j < sorted.length && compare(sorted[i], sorted[j]) === 0) j++;
    if (j - i > 1) ties.push(sorted.slice(i, j).map((r) => r.teamName));
    i = j;
  }
  return { rows: sorted.map((r, i) => ({ ...r, regularSeasonRank: i + 1 })), ties };
}

/** The ranks the draft order comes from: final ranks once every team has one. */
export function draftRanks(rows: Pick<StandingInput, 'teamId' | 'regularSeasonRank' | 'finalRank'>[]): { source: 'final' | 'regularSeason'; rank: Map<string, number> } {
  const final = rows.length > 0 && rows.every((r) => r.finalRank !== null);
  return { source: final ? 'final' : 'regularSeason', rank: new Map(rows.map((r) => [r.teamId, (final ? r.finalRank : r.regularSeasonRank)!])) };
}
