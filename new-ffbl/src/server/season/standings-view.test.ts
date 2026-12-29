import { describe, expect, it } from 'vitest';
import { divisionView, finalTiers, hasFinal, leagueView, standingsView } from './standings-view';

type R = { teamName: string; division: string | null; regularSeasonRank: number; finalRank: number | null };
const rows = (n: number, final = true): R[] =>
  Array.from({ length: n }, (_, i) => ({ teamName: `T${i + 1}`, division: i % 2 ? 'West' : 'East', regularSeasonRank: i + 1, finalRank: final ? n - i : null }));

describe('standingsView', () => {
  it('defaults to League, and offers Final only once every team has a final rank', () => {
    expect(standingsView(undefined, true)).toBe('league');
    expect(standingsView('division', false)).toBe('division');
    expect(standingsView('final', true)).toBe('final');
    expect(standingsView('final', false)).toBe('league');
    expect(standingsView('bogus', true)).toBe('league');
    expect(hasFinal(rows(4))).toBe(true);
    expect(hasFinal([...rows(3), { ...rows(1)[0], finalRank: null }])).toBe(false);
    expect(hasFinal([])).toBe(false);
  });
});

describe('leagueView and divisionView', () => {
  it('orders the league by season rank, and each division by place, in the season’s division order', () => {
    const r = rows(4);
    expect(leagueView([r[2], r[0], r[3], r[1]]).map((x) => x.teamName)).toEqual(['T1', 'T2', 'T3', 'T4']);
    expect(divisionView(r, ['West', 'East'])).toEqual([
      {
        division: 'West',
        rows: [
          { place: 1, row: r[1] },
          { place: 2, row: r[3] },
        ],
      },
      {
        division: 'East',
        rows: [
          { place: 1, row: r[0] },
          { place: 2, row: r[2] },
        ],
      },
    ]);
    expect(divisionView([{ ...r[0], division: null }], []).map((d) => d.division)).toEqual(['Unassigned']);
  });
});

describe('finalTiers', () => {
  it('splits 16 teams into a podium, the rest of the playoffs, consolation, and the bottom, with last place', () => {
    const t = finalTiers(rows(16), { playoffTeams: 6, consolationTeams: 6 });
    expect(t.podium.map((r) => r.finalRank)).toEqual([1, 2, 3]);
    expect(t.playoffs.map((r) => r.finalRank)).toEqual([4, 5, 6]);
    expect(t.consolation.map((r) => r.finalRank)).toEqual([7, 8, 9, 10, 11, 12]);
    expect(t.bottom.map((r) => r.finalRank)).toEqual([13, 14, 15, 16]);
    expect(t.last?.finalRank).toBe(16);
  });

  it('copes with small or unusual sizes', () => {
    const t = finalTiers(rows(4), { playoffTeams: 2, consolationTeams: 6 });
    expect(t.podium.map((r) => r.finalRank)).toEqual([1, 2]);
    expect(t.playoffs).toEqual([]);
    expect(t.consolation.map((r) => r.finalRank)).toEqual([3, 4]);
    expect(t.bottom).toEqual([]);
    expect(t.last?.finalRank).toBe(4);
  });
});
