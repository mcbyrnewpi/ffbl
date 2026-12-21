import { describe, expect, it } from 'vitest';
import { choicesFromMoves, missingPlacements, needsMovesWindow, rosterAfter, toMoves, type MovesSettings } from './trade-moves';

const SETTINGS: MovesSettings = { enforceRosterLimits: true, mlbLimit: 25, aaaLimit: 2, aaLimit: 6, aLimit: 6, ilLimit: 5, il60Limit: null, naLimit: 2 };
const p = (id: string, level: string | null, status = 'ACTIVE') => ({ id, level, status });

describe('toMoves', () => {
  const roster = [p('a', 'MLB'), p('b', 'AAA', 'IL'), p('c', null, 'NA'), p('d', 'AA')];

  it('turns each choice into the moves the server expects', () => {
    const moves = toMoves({ a: 'LEVEL:AAA', b: 'ACTIVATE:AAA', c: 'ACTIVATE:AA', d: 'DROP' }, roster, { x: 'AA', y: '' });
    expect(moves).toEqual({
      drops: ['d'],
      levelChanges: [{ playerId: 'a', newLevel: 'AAA' }, { playerId: 'c', newLevel: 'AA' }],
      statusChanges: [{ playerId: 'b', newStatus: 'ACTIVE' }, { playerId: 'c', newStatus: 'ACTIVE' }],
      placements: [{ playerId: 'x', level: 'AA' }],
    });
  });

  it('activating at a new level also changes the level', () => {
    expect(toMoves({ b: 'ACTIVATE:MLB' }, roster, {}).levelChanges).toEqual([{ playerId: 'b', newLevel: 'MLB' }]);
  });

  it('leaves untouched players out', () => {
    expect(toMoves({ a: '' }, roster, {})).toEqual({ drops: [], levelChanges: [], statusChanges: [], placements: [] });
  });
});

describe('rosterAfter', () => {
  it('counts incoming players at the level chosen for them', () => {
    const base = { roster: [p('a', 'AAA')], incoming: [p('x', 'AAA'), p('y', 'AAA')], outgoingIds: [], settings: SETTINGS };
    expect(rosterAfter({ ...base, moves: toMoves({}, base.roster, { x: 'AAA', y: 'AAA' }) }).over).toEqual(['AAA is over its limit (3/2).']);
    expect(rosterAfter({ ...base, moves: toMoves({}, base.roster, { x: 'AAA', y: 'AA' }) }).over).toEqual([]);
  });

  it('counts pending activations', () => {
    const roster = [p('a', 'AAA'), p('b', 'AAA'), p('c', 'AAA', 'IL')];
    const { counts, over } = rosterAfter({ roster, incoming: [], outgoingIds: [], moves: toMoves({ c: 'ACTIVATE:AAA' }, roster, {}), settings: SETTINGS });
    expect([counts.AAA, counts.IL]).toEqual([3, 0]);
    expect(over).toHaveLength(1);
  });

  it('reports nothing over when the league has limits switched off', () => {
    const roster = [p('a', 'AAA'), p('b', 'AAA'), p('c', 'AAA')];
    const result = rosterAfter({ roster, incoming: [], outgoingIds: [], moves: toMoves({}, roster, {}), settings: { ...SETTINGS, enforceRosterLimits: false } });
    expect(result.counts.AAA).toBe(3);
    expect(result.over).toEqual([]);
  });
});

describe('missingPlacements', () => {
  it('lists active incoming players with no level chosen; IL and NA players can keep their spot', () => {
    const incoming = [p('x', 'AAA'), p('y', 'AAA', 'IL'), p('z', null)];
    expect(missingPlacements(incoming, { x: 'AAA' })).toEqual(['z']);
    expect(missingPlacements(incoming, { x: '', z: 'MLB' })).toEqual(['x']);
  });
});

describe('needsMovesWindow', () => {
  const base = { roster: [p('a', 'AAA')], outgoingIds: [], settings: SETTINGS };

  it('opens whenever an active player is coming in, so his level can be chosen', () => {
    expect(needsMovesWindow({ ...base, incoming: [p('x', 'MLB')] })).toBe(true);
  });

  it('stays shut for picks only, or players arriving on a list, while the roster fits', () => {
    expect(needsMovesWindow({ ...base, incoming: [] })).toBe(false);
    expect(needsMovesWindow({ ...base, incoming: [p('x', 'MLB', 'IL')] })).toBe(false);
  });

  it('opens when the trade alone would put the roster over a limit', () => {
    expect(needsMovesWindow({ ...base, incoming: [p('x', 'MLB', 'NA'), p('y', 'MLB', 'NA'), p('z', 'MLB', 'NA')] })).toBe(true);
  });
});

describe('choicesFromMoves', () => {
  const roster = [p('a', 'MLB'), p('b', 'AAA', 'IL'), p('c', null, 'NA'), p('d', 'AA')];

  it('turns stored moves back into the choices that made them', () => {
    const own = { a: 'LEVEL:AAA', b: 'ACTIVATE:AAA', c: 'ACTIVATE:AA', d: 'DROP' } as const;
    const placements = { x: 'AA' } as const;
    const moves = toMoves(own, roster, placements);
    expect(choicesFromMoves(moves, roster)).toEqual({ own, placements });
  });
});
