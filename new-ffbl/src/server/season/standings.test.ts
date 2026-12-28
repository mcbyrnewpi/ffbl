import { describe, expect, it } from 'vitest';
import { autoRank, draftRanks, rankProblems, type StandingInput } from './standings';

const row = (teamName: string, data: Partial<StandingInput> = {}): StandingInput => ({
  teamId: teamName.toLowerCase(),
  teamName,
  division: null,
  wins: 0,
  losses: 0,
  ties: 0,
  regularSeasonRank: null,
  finalRank: null,
  isPlayoffTeam: false,
  ...data,
});

describe('rankProblems', () => {
  it('accepts season ranks 1 to N, with or without a full set of final ranks', () => {
    const rows = [row('Alpha', { regularSeasonRank: 1 }), row('Bravo', { regularSeasonRank: 2 })];
    expect(rankProblems(rows)).toEqual([]);
    expect(rankProblems(rows.map((r, i) => ({ ...r, finalRank: 2 - i })))).toEqual([]);
  });

  it('names a repeated rank and the teams sharing it', () => {
    const rows = [row('Alpha', { regularSeasonRank: 1, finalRank: 1 }), row('Bravo', { regularSeasonRank: 1, finalRank: 1 }), row('Charlie', { regularSeasonRank: 3, finalRank: 3 })];
    expect(rankProblems(rows)).toEqual(['Season rank 1 is used more than once: Alpha and Bravo.', 'Final rank 1 is used more than once: Alpha and Bravo.']);
  });

  it('needs every season rank, and final ranks for all teams or none', () => {
    expect(rankProblems([row('Alpha', { regularSeasonRank: 1 }), row('Bravo')])).toEqual(['Give every team a season rank from 1 to 2.']);
    expect(rankProblems([row('Alpha', { regularSeasonRank: 1, finalRank: 1 }), row('Bravo', { regularSeasonRank: 2 })])).toEqual([
      'Give every team a final rank from 1 to 2, or leave them all blank.',
    ]);
    expect(rankProblems([row('Alpha', { regularSeasonRank: 1 }), row('Bravo', { regularSeasonRank: 5 })])).toEqual(['Give every team a season rank from 1 to 2.']);
  });
});

describe('autoRank', () => {
  it('ranks by win %, then wins, then fewer losses, and flags ties it cannot break', () => {
    const { rows, ties } = autoRank([
      row('Alpha', { wins: 80, losses: 82 }),
      row('Bravo', { wins: 90, losses: 72 }),
      row('Charlie', { wins: 80, losses: 82 }),
      row('Delta', { wins: 45, losses: 36, ties: 0 }), // .556, fewer wins than Bravo's .556
    ]);
    expect(rows.map((r) => [r.teamName, r.regularSeasonRank])).toEqual([
      ['Bravo', 1],
      ['Delta', 2],
      ['Alpha', 3],
      ['Charlie', 4],
    ]);
    expect(ties).toEqual([['Alpha', 'Charlie']]);
  });
});

describe('draftRanks', () => {
  it('uses final ranks once every team has one, otherwise season ranks', () => {
    const season = [row('Alpha', { regularSeasonRank: 1 }), row('Bravo', { regularSeasonRank: 2 })];
    expect(draftRanks(season)).toEqual({ source: 'regularSeason', rank: new Map([['alpha', 1], ['bravo', 2]]) });
    const final = season.map((r, i) => ({ ...r, finalRank: 2 - i }));
    expect(draftRanks(final)).toEqual({ source: 'final', rank: new Map([['alpha', 2], ['bravo', 1]]) });
    expect(draftRanks([{ ...final[0] }, { ...final[1], finalRank: null }]).source).toBe('regularSeason');
  });
});
