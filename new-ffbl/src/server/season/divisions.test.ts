import { describe, expect, it } from 'vitest';
import { applyDivisionEdits, divisionNames, teamDivision } from './divisions';

describe('divisionNames', () => {
  it("uses the season's own list, else the names in its standings, else last season's", () => {
    expect(divisionNames({ saved: ['East', 'West'], standings: ['North'], previous: ['South'] })).toEqual(['East', 'West']);
    expect(divisionNames({ saved: [], standings: ['West', null, 'East', 'West'], previous: ['South'] })).toEqual(['East', 'West']);
    expect(divisionNames({ saved: [], standings: [null], previous: ['South'] })).toEqual(['South']);
  });
});

describe('teamDivision', () => {
  it("is the team's saved division this season, else last season's if it still exists", () => {
    expect(teamDivision({ current: 'East', previous: 'West', names: ['East', 'West'] })).toBe('East');
    expect(teamDivision({ current: null, previous: 'West', names: ['East', 'West'] })).toBe('West');
    expect(teamDivision({ current: null, previous: 'Gone', names: ['East', 'West'] })).toBeNull();
  });
});

describe('applyDivisionEdits', () => {
  const current = ['East', 'West'];

  it('adds, renames, and removes, and reports the renames to carry over', () => {
    const result = applyDivisionEdits(
      current,
      [
        { from: 'East', name: ' Baron and the Baronettes ' },
        { from: null, name: 'Central' },
      ],
      new Set(),
    );
    expect(result).toEqual({ ok: true, names: ['Baron and the Baronettes', 'Central'], renames: [{ from: 'East', to: 'Baron and the Baronettes' }] });
  });

  it('refuses blank, repeated (ignoring case), too many, or unknown names', () => {
    expect(applyDivisionEdits(current, [{ from: null, name: '  ' }], new Set())).toEqual({ ok: false, problem: 'Give every division a name.' });
    expect(
      applyDivisionEdits(
        current,
        [
          { from: 'East', name: 'West' },
          { from: 'West', name: 'west' },
        ],
        new Set(),
      ),
    ).toEqual({ ok: false, problem: '"west" is used twice.' });
    const nine = Array.from({ length: 9 }, (_, i) => ({ from: null, name: `D${i}` }));
    expect(applyDivisionEdits([], nine, new Set())).toEqual({ ok: false, problem: 'A season can have at most 8 divisions.' });
    expect(applyDivisionEdits(current, [{ from: 'North', name: 'North' }], new Set())).toMatchObject({ ok: false });
  });

  it("won't remove a division that teams are still in", () => {
    expect(applyDivisionEdits(current, [{ from: 'East', name: 'East' }], new Set(['West']))).toEqual({
      ok: false,
      problem: 'Teams are still in West. Move them to another division first.',
    });
  });
});
