import { describe, expect, it } from 'vitest';
import { pickAction, pickCardText, pickLabel, pickName, pickTradeName } from './picks';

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

  it('shows nothing on a used pick', () => {
    expect(pickAction({ ...pick, playerId: 'p1' }, open)).toBe('none');
  });

  it('shows nothing to visitors without a team, locked or not, like player rows', () => {
    expect(pickAction(pick, { ...open, viewerTeamId: null })).toBe('none');
    expect(pickAction({ ...pick, isTradeLocked: true }, { ...open, viewerTeamId: null })).toBe('none');
  });
});

describe('pickCardText', () => {
  const pick = { year: 2027, round: 1, originalOwnerId: 'monks', currentOwnerId: 'monks' };

  it('keeps the title short for the narrow builder cards, with the original team below', () => {
    expect(pickCardText(pick, "Monk's Café")).toEqual({ title: '2027 1st', subtitle: "Monk's Café" });
  });

  it("says where another team's pick came from", () => {
    expect(pickCardText({ ...pick, currentOwnerId: 'bullets' }, "Monk's Café")).toEqual({ title: '2027 1st', subtitle: "via Monk's Café" });
  });

  it('says Draft Pick when the original team is unknown', () => {
    expect(pickCardText(pick, null).subtitle).toBe('Draft Pick');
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
