import { describe, expect, it } from 'vitest';
import { builderSetup, type SetupInput } from './trade-builder-setup';

const ME = 'bridge';
const base: SetupInput = {
  viewerTeamId: ME,
  teams: [{ id: 'bullets' }, { id: ME }, { id: 'monks' }],
  players: [
    { id: 'mine', teamId: ME },
    { id: 'theirs', teamId: 'monks' },
  ],
  picks: [
    { id: 'my-pick', currentOwnerId: ME },
    { id: 'their-pick', currentOwnerId: 'monks' },
  ],
};

describe('builderSetup', () => {
  it('starts with only your team, browsing your own assets (RH19)', () => {
    const setup = builderSetup(base);
    expect(setup.involvedTeamIds).toEqual([ME]);
    expect(setup.viewingTeamId).toBe(ME);
    expect(setup.zoneOf('PLAYER', 'theirs', false)).toBe('roster');
  });

  it("puts another team's player you asked for in your block, with his team in the trade", () => {
    const setup = builderSetup({ ...base, addPlayerId: 'theirs' });
    expect(setup.involvedTeamIds).toEqual([ME, 'monks']);
    expect(setup.zoneOf('PLAYER', 'theirs', false)).toBe(`trade-block-${ME}`);
    expect(setup.zoneOf('PLAYER', 'mine', false)).toBe('roster');
  });

  it("puts another team's pick you asked for in your block, with its owner in the trade", () => {
    const setup = builderSetup({ ...base, addPickId: 'their-pick' });
    expect(setup.involvedTeamIds).toEqual([ME, 'monks']);
    expect(setup.zoneOf('PICK', 'their-pick', false)).toBe(`trade-block-${ME}`);
  });

  it("sends your own pick to the partner named, as the draft page's link asks", () => {
    const setup = builderSetup({ ...base, addPickId: 'my-pick', partnerTeamId: 'bullets' });
    expect(setup.involvedTeamIds).toEqual([ME, 'bullets']);
    expect(setup.zoneOf('PICK', 'my-pick', false)).toBe('trade-block-bullets');
  });

  it('leaves your own pick or player on your roster when no partner is named', () => {
    expect(builderSetup({ ...base, addPickId: 'my-pick' }).zoneOf('PICK', 'my-pick', false)).toBe('roster');
    expect(builderSetup({ ...base, addPlayerId: 'mine' }).zoneOf('PLAYER', 'mine', false)).toBe('roster');
    expect(builderSetup({ ...base, addPlayerId: 'mine' }).involvedTeamIds).toEqual([ME]);
  });

  it('keeps a locked asset on its roster, but brings its team in so the lock shows', () => {
    const setup = builderSetup({ ...base, addPickId: 'their-pick' });
    expect(setup.zoneOf('PICK', 'their-pick', true)).toBe('roster');
    expect(setup.involvedTeamIds).toEqual([ME, 'monks']);
  });

  it("rebuilds a counter from the trade's assets", () => {
    const counter = {
      assets: [
        { fromTeamId: 'monks', toTeamId: ME, playerId: 'theirs', draftPickId: null },
        { fromTeamId: ME, toTeamId: 'monks', playerId: null, draftPickId: 'my-pick' },
      ],
    };
    const setup = builderSetup({ ...base, counter });
    expect(setup.involvedTeamIds).toEqual(['monks', ME]);
    expect(setup.zoneOf('PLAYER', 'theirs', false)).toBe(`trade-block-${ME}`);
    expect(setup.zoneOf('PICK', 'my-pick', false)).toBe('trade-block-monks');
  });

  it('browses the first team when the viewer has none', () => {
    expect(builderSetup({ ...base, viewerTeamId: '' }).viewingTeamId).toBe('bullets');
  });
});
