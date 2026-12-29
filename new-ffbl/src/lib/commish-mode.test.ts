import { describe, expect, it } from 'vitest';
import { addTeamId } from './commish-mode';

describe('addTeamId', () => {
  const teams = [{ id: 'a' }, { id: 'b' }];

  it('adds to your own team outside Commish Mode, whatever was chosen', () => {
    expect(addTeamId({ actsAsCommish: false, chosen: 'b', myTeamId: 'a', teams })).toBe('a');
    expect(addTeamId({ actsAsCommish: false, chosen: 'b', myTeamId: null, teams })).toBeNull();
  });

  it("starts from the commissioner's own team in Commish Mode", () => {
    expect(addTeamId({ actsAsCommish: true, chosen: null, myTeamId: 'b', teams })).toBe('b');
  });

  it('starts from the first team for a commissioner without one', () => {
    expect(addTeamId({ actsAsCommish: true, chosen: null, myTeamId: null, teams })).toBe('a');
  });

  it('uses the chosen team, if it exists', () => {
    expect(addTeamId({ actsAsCommish: true, chosen: 'b', myTeamId: 'a', teams })).toBe('b');
    expect(addTeamId({ actsAsCommish: true, chosen: 'gone', myTeamId: 'a', teams })).toBe('a');
  });

  it('keeps your own team while the team list is still loading', () => {
    expect(addTeamId({ actsAsCommish: true, chosen: null, myTeamId: 'a', teams: [] })).toBe('a');
  });
});
