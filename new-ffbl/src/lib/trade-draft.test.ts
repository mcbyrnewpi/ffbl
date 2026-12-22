import { describe, expect, it } from 'vitest';
import {
  addAsset,
  addTeam,
  emptyDraft,
  receiversFor,
  removeAsset,
  removeTeam,
  onlyLevels,
  startingMoves,
  rosterImpact,
  yourMoves,
  type TradeDraft,
} from './trade-draft';

const settings = { mlbLimit: 2, aaaLimit: 1, aaLimit: 1, aLimit: 1, ilLimit: 1, il60Limit: null, naLimit: 1, enforceRosterLimits: true };
const rosters = {
  me: [
    { id: 'm1', level: 'MLB', status: 'ACTIVE' },
    { id: 'm2', level: 'AAA', status: 'ACTIVE' },
  ],
  them: [
    { id: 't1', level: 'MLB', status: 'ACTIVE' },
    { id: 't2', level: 'MLB', status: 'ACTIVE' },
    { id: 't3', level: 'AAA', status: 'ACTIVE' },
  ],
};

describe('trade draft', () => {
  it('starts with only your team', () => {
    expect(emptyDraft('me')).toEqual({ teamIds: ['me'], assets: [] });
  });

  it('adds a team once, and sends an asset to the other team', () => {
    let d = addTeam(addTeam(emptyDraft('me'), 'them'), 'them');
    expect(d.teamIds).toEqual(['me', 'them']);
    d = addAsset(d, { kind: 'PLAYER', id: 't1', fromTeamId: 'them' }, 'me');
    expect(d.assets).toEqual([{ kind: 'PLAYER', id: 't1', fromTeamId: 'them', toTeamId: 'me' }]);
  });

  it("brings the asset's team into the trade when it isn't in yet", () => {
    const d = addAsset(emptyDraft('me'), { kind: 'PICK', id: 'k1', fromTeamId: 'them' }, 'me');
    expect(d.teamIds).toEqual(['me', 'them']);
  });

  it('moves an asset that is already in the trade instead of adding it twice', () => {
    let d: TradeDraft = { teamIds: ['me', 'them', 'third'], assets: [] };
    d = addAsset(d, { kind: 'PLAYER', id: 't1', fromTeamId: 'them' }, 'me');
    d = addAsset(d, { kind: 'PLAYER', id: 't1', fromTeamId: 'them' }, 'third');
    expect(d.assets).toEqual([{ kind: 'PLAYER', id: 't1', fromTeamId: 'them', toTeamId: 'third' }]);
  });

  it('never sends an asset to its own team', () => {
    const d = addAsset(addTeam(emptyDraft('me'), 'them'), { kind: 'PLAYER', id: 'm1', fromTeamId: 'me' }, 'me');
    expect(d.assets).toEqual([]);
  });

  it('removes an asset', () => {
    const d = addAsset(emptyDraft('me'), { kind: 'PLAYER', id: 't1', fromTeamId: 'them' }, 'me');
    expect(removeAsset(d, 't1').assets).toEqual([]);
  });

  it("removes a team with everything it sends or receives, but never yours", () => {
    let d = addAsset(emptyDraft('me'), { kind: 'PLAYER', id: 't1', fromTeamId: 'them' }, 'me');
    d = addAsset(d, { kind: 'PLAYER', id: 'm1', fromTeamId: 'me' }, 'them');
    expect(removeTeam(d, 'them')).toEqual({ teamIds: ['me'], assets: [] });
    expect(removeTeam(d, 'me')).toBe(d);
  });

  it('lists who can receive an asset: every other team in the trade', () => {
    const d: TradeDraft = { teamIds: ['me', 'them', 'third'], assets: [] };
    expect(receiversFor(d, 'them')).toEqual(['me', 'third']);
  });
});

describe('rosterImpact', () => {
  it("shows each team's counts before and after, and what goes over", () => {
    let d = addAsset(emptyDraft('me'), { kind: 'PLAYER', id: 't1', fromTeamId: 'them' }, 'me');
    d = addAsset(d, { kind: 'PLAYER', id: 'm2', fromTeamId: 'me' }, 'them');

    const mine = rosterImpact(d, 'me', rosters, settings);
    expect(mine.rows.find((r) => r.key === 'MLB')).toMatchObject({ before: 1, after: 2, limit: 2, over: 0 });
    expect(mine.rows.find((r) => r.key === 'AAA')).toMatchObject({ before: 1, after: 0 });
    expect(mine.overCount).toBe(0);

    const theirs = rosterImpact(d, 'them', rosters, settings);
    expect(theirs.rows.find((r) => r.key === 'AAA')).toMatchObject({ before: 1, after: 2, limit: 1, over: 1 });
    expect(theirs.overCount).toBe(1);
  });

  it('ignores picks, which take no roster spot', () => {
    const d = addAsset(emptyDraft('me'), { kind: 'PICK', id: 'k1', fromTeamId: 'them' }, 'me');
    expect(rosterImpact(d, 'me', rosters, settings).rows.every((r) => r.before === r.after)).toBe(true);
  });

  it('flags nothing when limits are off, but still counts', () => {
    const d = addAsset(emptyDraft('me'), { kind: 'PLAYER', id: 'm2', fromTeamId: 'me' }, 'them');
    const theirs = rosterImpact(d, 'them', rosters, { ...settings, enforceRosterLimits: false });
    expect(theirs.rows.find((r) => r.key === 'AAA')).toMatchObject({ after: 2, over: 0 });
    expect(theirs.overCount).toBe(0);
  });
});

describe('yourMoves', () => {
  // You get t1 (MLB) and t3 (AAA) for nothing: MLB 1 -> 2 of 2, AAA 1 -> 2 of 1.
  const d: TradeDraft = {
    teamIds: ['me', 'them'],
    assets: [
      { kind: 'PLAYER', id: 't1', fromTeamId: 'them', toTeamId: 'me' },
      { kind: 'PLAYER', id: 't3', fromTeamId: 'them', toTeamId: 'me' },
    ],
  };

  it('asks for a level for every active player coming in', () => {
    expect(yourMoves(d, 'me', rosters, {}, {}).missing).toEqual(['t1', 't3']);
    expect(yourMoves(d, 'me', rosters, {}, { t1: 'MLB', t3: 'AA' }).missing).toEqual([]);
  });

  it('counts your choices: placing and dropping bring you back under', () => {
    expect(rosterImpact(d, 'me', rosters, settings).overCount).toBe(1);
    const placed = yourMoves(d, 'me', rosters, {}, { t1: 'MLB', t3: 'AA' }).moves;
    expect(rosterImpact(d, 'me', rosters, settings, placed).overCount).toBe(0);
    const dropped = yourMoves(d, 'me', rosters, { m2: 'DROP' }, { t1: 'MLB', t3: 'AAA' }).moves;
    expect(rosterImpact(d, 'me', rosters, settings, dropped).rows.find((r) => r.key === 'AAA')).toMatchObject({ after: 1, over: 0 });
  });

  it("forgets choices for players who left the trade or are leaving in it", () => {
    const traded: TradeDraft = { ...d, assets: [...d.assets.filter((a) => a.id !== 't3'), { kind: 'PLAYER', id: 'm2', fromTeamId: 'me', toTeamId: 'them' }] };
    const { moves, missing } = yourMoves(traded, 'me', rosters, { m2: 'DROP', m1: 'LEVEL:AAA' }, { t3: 'AA', t1: 'MLB' });
    expect(moves.drops).toEqual([]);
    expect(moves.levelChanges).toEqual([{ playerId: 'm1', newLevel: 'AAA' }]);
    expect(moves.placements).toEqual([{ playerId: 't1', level: 'MLB' }]);
    expect(missing).toEqual([]);
  });
});

describe('onlyLevels', () => {
  const ok = (level: 'MLB' | 'AAA' | 'AA' | 'A') => ({ level, ok: true as const });
  const no = (level: 'MLB' | 'AAA' | 'AA' | 'A') => ({ level, ok: false as const, reason: 'Too old' });

  it("fills in an incoming player's level when only one is open to him", () => {
    const options = { vet: [ok('MLB'), no('AAA'), no('AA'), no('A')], kid: [ok('MLB'), ok('AAA'), ok('AA'), ok('A')] };
    expect(onlyLevels(['vet', 'kid'], options, {})).toEqual({ vet: 'MLB' });
  });

  it("never changes a level already chosen, or guesses without options", () => {
    const options = { vet: [ok('MLB'), no('AAA'), no('AA'), no('A')] };
    expect(onlyLevels(['vet'], options, { vet: 'AAA' })).toEqual({});
    expect(onlyLevels(['vet'], {}, {})).toEqual({});
  });
});

describe('startingMoves', () => {
  const only = (...levels: string[]) => ['MLB', 'AAA', 'AA', 'A'].map((level) => (levels.includes(level) ? { level, ok: true } : { level, ok: false, reason: 'no' })) as never;
  const roster = [
    { id: 'm1', level: 'MLB', status: 'ACTIVE' },
    { id: 'm2', level: 'AAA', status: 'ACTIVE' },
  ];

  it('fills in a level where only one fits, and leaves a real choice open', () => {
    const start = startingMoves({ roster, incomingIds: ['vet', 'kid'], options: { vet: only('MLB'), kid: only('AAA', 'AA') }, initialMoves: null });
    expect(start).toEqual({ own: {}, placements: { vet: 'MLB' } });
  });

  it("starts a held team from its earlier moves, which win over a filled-in level", () => {
    const initialMoves = { drops: ['m1'], levelChanges: [{ playerId: 'm2', newLevel: 'AA' as const }], statusChanges: [], placements: [{ playerId: 'kid', level: 'AA' as const }] };
    const start = startingMoves({ roster, incomingIds: ['kid', 'vet'], options: { kid: only('AA', 'A'), vet: only('MLB') }, initialMoves });
    expect(start).toEqual({ own: { m1: 'DROP', m2: 'LEVEL:AA' }, placements: { kid: 'AA', vet: 'MLB' } });
  });
});
