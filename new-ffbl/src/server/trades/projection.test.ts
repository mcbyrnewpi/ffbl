import { describe, expect, it } from 'vitest';
import { countRoster } from '@/server/roster/limits';
import { projectRoster, type ProjectedPlayer } from './projection';
import type { CorrespondingMoves } from './schemas';

const p = (id: string, level: string | null, status = 'ACTIVE'): ProjectedPlayer => ({ id, level, status });
const moves = (m: Partial<CorrespondingMoves> = {}): CorrespondingMoves => ({ drops: [], levelChanges: [], statusChanges: [], placements: [], ...m });

const counts = (input: Partial<Parameters<typeof projectRoster>[0]>) =>
  countRoster(projectRoster({ roster: [], incoming: [], outgoingIds: [], moves: moves(), ...input }));

describe('projectRoster', () => {
  it('removes outgoing and dropped players', () => {
    expect(counts({ roster: [p('a', 'AAA'), p('b', 'AAA'), p('c', 'AAA')], outgoingIds: ['a'], moves: moves({ drops: ['b'] }) }).AAA).toBe(1);
  });

  it('counts incoming players at their placement, or where they are without one', () => {
    const incoming = [p('x', 'AAA'), p('y', 'AAA')];
    expect(counts({ incoming }).AAA).toBe(2);
    const placed = counts({ incoming, moves: moves({ placements: [{ playerId: 'y', level: 'AA' }] }) });
    expect([placed.AAA, placed.AA]).toEqual([1, 1]);
  });

  it('keeps incoming players on the IL and NA lists, out of the level counts', () => {
    const c = counts({ incoming: [p('x', 'AAA', 'NA'), p('y', 'MLB', 'IL'), p('z', 'MLB', 'IL_60')] });
    expect(c).toMatchObject({ AAA: 0, MLB: 0, NA: 1, IL: 1, IL_60: 1 });
  });

  it('applies level changes and activations, including activating at a new level', () => {
    const roster = [p('a', 'MLB'), p('b', 'AAA', 'IL'), p('c', null, 'NA')];
    const c = counts({
      roster,
      moves: moves({
        levelChanges: [{ playerId: 'a', newLevel: 'AAA' }, { playerId: 'c', newLevel: 'AA' }],
        statusChanges: [{ playerId: 'b', newStatus: 'ACTIVE' }, { playerId: 'c', newStatus: 'ACTIVE' }],
      }),
    });
    expect(c).toMatchObject({ MLB: 0, AAA: 2, AA: 1, IL: 0, NA: 0 });
  });

  it('counts a player sent to a list', () => {
    expect(counts({ roster: [p('a', 'MLB')], moves: moves({ statusChanges: [{ playerId: 'a', newStatus: 'IL' }] }) })).toMatchObject({ MLB: 0, IL: 1 });
  });
});
