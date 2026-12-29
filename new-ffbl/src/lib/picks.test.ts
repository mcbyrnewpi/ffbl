import { describe, expect, it } from 'vitest';
import { draftSlots, isPickQuery, pickAction, pickLabel, pickMatches, pickName, pickSpot, pickSpotText, pickTradeName } from './picks';

describe('pickName', () => {
  it.each([
    [1, '2027 1st'],
    [2, '2027 2nd'],
    [3, '2027 3rd'],
    [4, '2027 4th'],
    [11, '2027 11th'],
    [21, '2027 21st'],
  ])('names round %i', (round, name) => {
    expect(pickName({ year: 2027, round })).toBe(name);
  });
});

describe('pickLabel', () => {
  const pick = { year: 2027, round: 1, originalOwnerId: 'monks', currentOwnerId: 'monks' };

  it('is just the year and round for a team holding its own pick', () => {
    expect(pickLabel(pick, "Monk's Café")).toBe('2027 1st');
  });

  it("names the original team when another team holds the pick, so a team's picks tell apart", () => {
    expect(pickLabel({ ...pick, currentOwnerId: 'bullets' }, "Monk's Café")).toBe("2027 1st · via Monk's Café");
  });

  it('falls back to the year and round when the original team is unknown', () => {
    expect(pickLabel({ ...pick, currentOwnerId: 'bullets' }, null)).toBe('2027 1st');
  });
});

describe('pickAction', () => {
  const pick = { currentOwnerId: 'bullets', playerId: null, isTradeLocked: false };
  const open = { viewerTeamId: 'bridge', deadlinePassed: false };

  it("offers Trade on another team's pick", () => {
    expect(pickAction(pick, open)).toBe('trade');
  });

  it('offers nothing on your own picks: you offer those from the builder', () => {
    expect(pickAction(pick, { ...open, viewerTeamId: 'bullets' })).toBe('none');
  });

  it('shows the trade closed after the deadline', () => {
    expect(pickAction(pick, { ...open, deadlinePassed: true })).toBe('closed');
  });

  it('shows the pick is in a proposed trade, for its own team too', () => {
    expect(pickAction({ ...pick, isTradeLocked: true }, open)).toBe('locked');
    expect(pickAction({ ...pick, isTradeLocked: true }, { ...open, viewerTeamId: 'bullets' })).toBe('locked');
  });

  it('offers nothing on a forfeited pick, even to the team that lost it', () => {
    expect(pickAction({ ...pick, forfeitedAt: new Date() }, open)).toBe('none');
    expect(pickAction({ ...pick, forfeitedAt: new Date(), isTradeLocked: true }, { ...open, viewerTeamId: 'bullets' })).toBe('none');
  });

  it('shows nothing on a used pick', () => {
    expect(pickAction({ ...pick, playerId: 'p1' }, open)).toBe('none');
  });

  it('shows nothing to visitors without a team, locked or not, like player rows', () => {
    expect(pickAction(pick, { ...open, viewerTeamId: null })).toBe('none');
    expect(pickAction({ ...pick, isTradeLocked: true }, { ...open, viewerTeamId: null })).toBe('none');
  });
});

describe('pickTradeName', () => {
  it("names the pick by its original team, which doesn't change as it's traded", () => {
    expect(pickTradeName({ year: 2028, round: 3 }, 'Bullet Club')).toBe("Bullet Club's 2028 3rd");
  });

  it('uses a bare apostrophe for a team name ending in s', () => {
    expect(pickTradeName({ year: 2027, round: 1 }, 'Chinballs')).toBe("Chinballs' 2027 1st");
  });

  it('falls back to the year and round when the original team is unknown', () => {
    expect(pickTradeName({ year: 2027, round: 1 }, null)).toBe('2027 1st');
  });
});

describe('draftSlots', () => {
  const teams = [
    { id: 'a', name: 'Alpha' },
    { id: 'b', name: 'Bravo' },
    { id: 'c', name: 'Charlie' },
  ];

  it('gives the worst-ranked team the first slot', () => {
    const slots = draftSlots(2028, teams, new Map([['a', 1], ['b', 3], ['c', 2]]));
    expect(slots).toEqual({ year: 2028, teamCount: 3, slot: new Map([['b', 1], ['c', 2], ['a', 3]]) });
  });

  it('has no estimate until every team has a rank', () => {
    expect(draftSlots(2028, teams, new Map([['a', 1], ['b', 2]]))).toBeNull();
  });
});

describe('pickSpot', () => {
  const slots = { year: 2028, teamCount: 16, slot: new Map([['bullets', 3]]) };

  it('reads a saved pick number as final', () => {
    expect(pickSpot({ year: 2028, round: 2, pickNumber: 19, originalOwnerId: 'bullets' }, null)).toEqual({ overall: 19, estimated: false });
  });

  it("estimates from the original team's slot, the same slot every round", () => {
    expect(pickSpot({ year: 2028, round: 2, pickNumber: null, originalOwnerId: 'bullets' }, slots)).toEqual({ overall: 19, estimated: true });
  });

  it('has no position for a later draft, which has no standings yet', () => {
    expect(pickSpot({ year: 2029, round: 1, pickNumber: null, originalOwnerId: 'bullets' }, slots)).toBeNull();
  });

  it('has no position without an estimate', () => {
    expect(pickSpot({ year: 2028, round: 1, pickNumber: null, originalOwnerId: 'bullets' }, null)).toBeNull();
  });
});

describe('pickSpotText', () => {
  it('marks an estimate', () => {
    expect(pickSpotText({ overall: 3, estimated: false })).toBe('pick #3');
    expect(pickSpotText({ overall: 7, estimated: true })).toBe('est. pick #7');
  });
});

describe('pickTradeName with a position', () => {
  it('adds the position after the name', () => {
    expect(pickTradeName({ year: 2028, round: 1 }, 'Bullet Club', { overall: 3, estimated: false })).toBe("Bullet Club's 2028 1st · pick #3");
    expect(pickTradeName({ year: 2028, round: 1 }, 'Chinballs', { overall: 7, estimated: true })).toBe("Chinballs' 2028 1st · est. pick #7");
  });

  it("uses a saved pick number when no position is given", () => {
    expect(pickTradeName({ year: 2028, round: 2, pickNumber: 19 }, 'Bullet Club')).toBe("Bullet Club's 2028 2nd · pick #19");
  });
});

describe('pickMatches', () => {
  const pick = { year: 2028, round: 1, spot: { overall: 3, estimated: true }, originalTeamName: 'Bullet Club', currentTeamName: 'Chinballs' };
  const later = { year: 2029, round: 2, spot: null, originalTeamName: 'Bridge Four', currentTeamName: 'Bridge Four' };

  it.each(['3rd overall', '3 overall', 'pick 3', 'pick #3', '#3', '3', 'est 3'])('finds the position from "%s"', (q) => {
    expect(pickMatches(q, pick)).toBe(true);
  });

  it.each(['1st overall', 'pick 4', '#19'])('skips another position for "%s"', (q) => {
    expect(pickMatches(q, pick)).toBe(false);
  });

  it.each(['1st', 'round 1', 'rd 1', 'first round', '2028 1st', '2028', 'bullet', 'bullet 1st', 'chinballs', '202'])('finds the round, year, or team from "%s"', (q) => {
    expect(pickMatches(q, pick)).toBe(true);
  });

  it.each(['2nd', 'round 2', '2029', 'bridge'])('skips another round, year, or team for "%s"', (q) => {
    expect(pickMatches(q, pick)).toBe(false);
  });

  it('never matches a position on a pick without one', () => {
    expect(pickMatches('2nd overall', later)).toBe(false);
    expect(pickMatches('2nd', later)).toBe(true);
  });

  it('matches everything on an empty search', () => {
    expect(pickMatches('  ', later)).toBe(true);
  });
});

describe('isPickQuery', () => {
  it.each(['1st overall', 'pick 3', '#3', 'round 1', 'rd 2', '2028 1st', 'bullet club 1st', 'first round', 'picks'])('treats "%s" as a pick search', (q) => {
    expect(isPickQuery(q)).toBe(true);
  });

  it.each(['trout', 'bullet club', 'ohtani', '3', 'j'])('leaves "%s" to player search', (q) => {
    expect(isPickQuery(q)).toBe(false);
  });
});
