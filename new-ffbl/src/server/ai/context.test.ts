import { describe, expect, it } from 'vitest';
import { factIndex, lastMlbSeason, mlbFacts, minorsFacts, pickAsset, playerAsset, renderContext, seasonNote, team, type TradeContext } from './context';

const hit = (season: string, stat: Record<string, unknown>, sport = 'MLB') => ({ season, sport: { abbreviation: sport }, stat });
const alonso = {
  stats: [
    {
      type: { displayName: 'yearByYear' },
      group: { displayName: 'hitting' },
      splits: [
        hit('2025', { gamesPlayed: 162, plateAppearances: 709, avg: '.272', runs: 87, homeRuns: 38, rbi: 126, stolenBases: 1, ops: '.871' }),
        hit('2026', { gamesPlayed: 161, plateAppearances: 700, avg: '.267', runs: 100, homeRuns: 43, rbi: 113, stolenBases: 5, ops: '.885' }),
        { ...hit('2026', { gamesPlayed: 60, plateAppearances: 250, avg: '.250', runs: 30, homeRuns: 15, rbi: 40, stolenBases: 2, ops: '.800' }), team: { name: 'Mets' } },
      ],
    },
    {
      type: { displayName: 'career' },
      group: { displayName: 'hitting' },
      splits: [{ stat: { gamesPlayed: 1169, plateAppearances: 5016, avg: '.255', runs: 680, homeRuns: 307, rbi: 825, stolenBases: 23, ops: '.861' } }],
    },
  ],
};

describe('mlbFacts', () => {
  it("gives the last two seasons' totals and the career line, in the league's categories", () => {
    expect(mlbFacts('P1', '1B', alonso)).toEqual([
      { id: 'P1.mlb', text: '2026 MLB hitting: 161 G, 700 PA, .267 AVG, 100 R, 43 HR, 113 RBI, 5 SB, .885 OPS' },
      { id: 'P1.mlbPrev', text: '2025 MLB hitting: 162 G, 709 PA, .272 AVG, 87 R, 38 HR, 126 RBI, 1 SB, .871 OPS' },
      { id: 'P1.career', text: 'MLB career hitting: 1169 G, 5016 PA, .255 AVG, 680 R, 307 HR, 825 RBI, 23 SB, .861 OPS' },
    ]);
  });

  it('gives pitchers their pitching categories', () => {
    const raw = {
      stats: [
        {
          type: { displayName: 'yearByYear' },
          group: { displayName: 'pitching' },
          splits: [
            hit('2026', { gamesPlayed: 31, gamesStarted: 31, inningsPitched: '190.1', wins: 14, strikeOuts: 210, era: '3.21', whip: '1.08', strikeoutWalkRatio: '4.20', saves: 0 }),
          ],
        },
      ],
    };
    expect(mlbFacts('P2', 'SP', raw)).toEqual([{ id: 'P2.mlb', text: '2026 MLB pitching: 31 G (31 GS), 190.1 IP, 14 W, 210 K, 3.21 ERA, 1.08 WHIP, 4.20 K/BB, 0 SV' }]);
  });

  it('says nothing for a player with no MLB profile', () => {
    expect(mlbFacts('P1', 'OF', null)).toEqual([]);
  });
});

describe('minorsFacts', () => {
  const minors = [
    {
      group: { displayName: 'hitting' },
      splits: [
        hit('2024', { avg: '.273', homeRuns: 2 }, 'A'),
        hit('2025', { avg: '.281', homeRuns: 15 }, 'Minors'),
        hit('2025', { avg: '.302', homeRuns: 4 }, 'A+'),
        hit('2025', { avg: '.178', homeRuns: 3 }, 'AAA'),
        hit('2023', { avg: '.300', homeRuns: 1 }, 'ROK'),
      ],
    },
  ];

  it('gives the two latest seasons by level, without the all-levels total', () => {
    const facts = minorsFacts('P2', 'OF', minors);
    expect(facts.map((f) => f.id)).toEqual(['P2.minors2025', 'P2.minors2024']);
    expect(facts[0].text).toMatch(/^2025 minor leagues \(hitting\), by level: A\+: .*\.302 AVG.*; AAA: .*\.178 AVG/);
    expect(facts[0].text).not.toContain('.281');
  });

  it('leaves out seasons before his last full MLB season (old history, or rehab stints)', () => {
    expect(minorsFacts('P2', 'OF', minors, 2024).map((f) => f.id)).toEqual(['P2.minors2025']);
    expect(lastMlbSeason(alonso)).toBe(2026);
    expect(lastMlbSeason(null)).toBe(0);
  });
});

describe('playerAsset', () => {
  it('describes the player, his prospect ranking and grades, and drops stray &nbsp; keys', () => {
    const asset = playerAsset({
      key: 'P1',
      name: 'Carson Benge',
      from: 'Chinballs',
      to: 'Bullet Club',
      age: 23,
      position: 'OF',
      level: 'AAA',
      status: 'ACTIVE',
      mlbTeam: 'New York Mets',
      raw: null,
      minors: null,
      prospect: { year: 2026, rank: 13, eta: '2026', scouting: { hit: 60, '&nbsp;power': 55, report: 'Left-handed   hitter.' } },
    });
    expect(asset.facts).toEqual([
      { id: 'P1.bio', text: 'Age 23. OF. AAA level on his FFBL roster. real team: New York Mets.' },
      { id: 'P1.prospect', text: 'MLB Pipeline Top 100 (2026): #13, ETA 2026. Tool grades (20–80 scale): hit 60, power 55.' },
      { id: 'P1.report', text: 'Scouting report: Left-handed hitter.' },
    ]);
  });
});

describe('pickAsset', () => {
  const base = { key: 'K1', name: "Chinballs' 2027 1st", from: 'Chinballs', to: 'Bullet Club', round: 1, draftYear: 2027, teamCount: 16 };

  it('gives the slot once the order is set, or an estimate, or the range in its round', () => {
    expect(pickAsset({ ...base, year: 2027, spot: { overall: 1, estimated: false } }).facts[0].text).toBe('Pick #1 overall (round 1 of the 2027 draft), set by the draft order.');
    expect(pickAsset({ ...base, year: 2027, spot: { overall: 9, estimated: true } }).facts[0].text).toMatch(/^Estimated pick #9 overall .*the lottery can still move it\.$/);
    expect(pickAsset({ ...base, year: 2028, round: 2, spot: null }).facts[0].text).toContain('anywhere from pick #17 to #32');
  });

  it('says how far away the draft is', () => {
    expect(pickAsset({ ...base, year: 2027, spot: null }).facts[1].text).toBe('The 2027 draft is the next one.');
    expect(pickAsset({ ...base, year: 2029, spot: null }).facts[1].text).toMatch(/2 drafts after the next one \(2027\)/);
  });
});

describe('team', () => {
  it('gives the standing as a category record, and depth at the trade positions, best level first', () => {
    const minor = (name: string, level: string) => ({ name, level, age: 21, status: 'ACTIVE', rank: null });
    const t = team({
      key: 'T1',
      name: 'Chinballs',
      receives: ['P1'],
      sends: ['P2'],
      standing: { year: 2026, rank: 2, teamCount: 16, final: true, wins: 150, losses: 101, ties: 13 },
      depth: [
        {
          position: '1B',
          players: [
            { name: 'Ty Prospect', level: 'AA', age: 20, status: 'ACTIVE', rank: { year: 2026, rank: 40 } },
            { name: 'Vet Slugger', level: 'MLB', age: 31, status: 'IL', rank: null },
          ],
        },
        { position: 'C', players: [] },
        { position: 'OF', players: ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'].map((n) => minor(n, 'A')) },
      ],
    });
    expect(t.facts[0]).toEqual({ id: 'T1.standing', text: '2026 final standing: 2nd of 16; category record 150-101-13 (W-L-T, each H2H category counts).' });
    expect(t.facts[1].id).toBe('T1.depth');
    expect(t.facts[1].text).toContain('1B: Vet Slugger (MLB, age 31, on the IL); Ty Prospect (AA, age 20, 2026 Top 100 #40). C: nobody. OF: A (A, age 21);');
    expect(t.facts[1].text).toMatch(/F \(A, age 21\); and 2 more\.$/);
  });

  it('leaves depth out when no traded player has a position', () => {
    expect(team({ key: 'T1', name: 'X', receives: [], sends: [], standing: null, depth: [] }).facts).toEqual([]);
  });
});

describe('seasonNote', () => {
  it('calls out a trade made while the draft is live', () => {
    const note = seasonNote({ phase: 'POST_COMPLIANCE', activeSeason: 2027, draftYear: 2027, tradeDeadline: null }, '2027-03-20', { year: 2027, onClock: 17, made: 16 });
    expect(note).toBe(
      `It's draft night: the 2027 draft is live, with 16 picks made and pick #17 on the clock. This trade was made mid-draft. The 2027 draft comes before the 2027 season, so "this season" means 2027.`,
    );
    expect(seasonNote({ phase: 'POST_COMPLIANCE', activeSeason: 2027, draftYear: 2027, tradeDeadline: null }, '2027-03-20', { year: 2027, onClock: 1, made: 0 })).toMatch(
      /^It's draft day: the 2027 draft is open and about to start\. This trade was made on draft day\./,
    );
  });

  it('says which season "this season" is', () => {
    expect(seasonNote({ phase: 'OFFSEASON', activeSeason: 2027, draftYear: 2027, tradeDeadline: null }, '2026-12-31')).toContain('"this season" means 2027');
    expect(seasonNote({ phase: 'REGULAR_SEASON', activeSeason: 2027, draftYear: 2027, tradeDeadline: new Date('2027-08-01T12:00:00Z') }, '2027-06-01')).toBe(
      'The 2027 regular season is under way. The trade deadline is 2027-08-01. The next draft is 2028.',
    );
  });
});

describe('renderContext and factIndex', () => {
  it('lists every fact under its team or asset, by id', () => {
    const ctx: TradeContext = {
      version: 1,
      asOf: '2026-12-31',
      seasonNote: 'Offseason.',
      teams: [{ key: 'T1', name: 'Geckos', receives: ['P1'], sends: [], facts: [{ id: 'T1.standing', text: '11th of 16.' }] }],
      assets: [{ key: 'P1', kind: 'PLAYER', name: 'Cal Raleigh', from: 'Bridge Four', to: 'Geckos', facts: [{ id: 'P1.bio', text: 'Age 30.' }] }],
    };
    expect(renderContext(ctx)).toBe(
      [
        'TODAY: 2026-12-31. Offseason.',
        '',
        'TEAMS IN THE TRADE',
        '[T1] Geckos: receives P1; sends nothing',
        '  T1.standing: 11th of 16.',
        '',
        'ASSETS',
        '[P1] Cal Raleigh (player), from Bridge Four to Geckos',
        '  P1.bio: Age 30.',
      ].join('\n'),
    );
    expect([...factIndex(ctx).keys()]).toEqual(['T1.standing', 'P1.bio']);
  });
});
