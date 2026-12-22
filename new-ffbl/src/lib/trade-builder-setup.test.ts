import { describe, expect, it } from 'vitest';
import { builderSetup, type SetupInput } from './trade-builder-setup';

const ME = 'bridge';
const base: SetupInput = {
  viewerTeamId: ME,
  players: [
    { id: 'mine', teamId: ME, isTradeLocked: false },
    { id: 'theirs', teamId: 'monks', isTradeLocked: false },
    { id: 'held', teamId: 'monks', isTradeLocked: true },
  ],
  picks: [
    { id: 'my-pick', currentTeamId: ME, isTradeLocked: false },
    { id: 'their-pick', currentTeamId: 'monks', isTradeLocked: false },
    { id: 'held-pick', currentTeamId: 'monks', isTradeLocked: true },
  ],
};
const asset = (kind: 'PLAYER' | 'PICK', id: string, fromTeamId: string, toTeamId: string) => ({ kind, id, fromTeamId, toTeamId });

describe('builderSetup', () => {
  it('starts with only your team, browsing your own assets (RH19)', () => {
    expect(builderSetup(base)).toEqual({ draft: { teamIds: [ME], assets: [] }, browsing: ME });
  });

  it("puts another team's player you asked for in the trade to you, with his team in it", () => {
    const { draft, browsing } = builderSetup({ ...base, addPlayerId: 'theirs' });
    expect(draft).toEqual({ teamIds: [ME, 'monks'], assets: [asset('PLAYER', 'theirs', 'monks', ME)] });
    expect(browsing).toBe(ME);
  });

  it("puts another team's pick you asked for in the trade to you", () => {
    expect(builderSetup({ ...base, addPickId: 'their-pick' }).draft).toEqual({ teamIds: [ME, 'monks'], assets: [asset('PICK', 'their-pick', 'monks', ME)] });
  });

  it("sends your own pick to the partner named, as the draft page's link asks", () => {
    expect(builderSetup({ ...base, addPickId: 'my-pick', partnerTeamId: 'bullets' }).draft).toEqual({
      teamIds: [ME, 'bullets'],
      assets: [asset('PICK', 'my-pick', ME, 'bullets')],
    });
  });

  it('leaves your own pick or player out when no partner is named', () => {
    expect(builderSetup({ ...base, addPickId: 'my-pick' }).draft).toEqual({ teamIds: [ME], assets: [] });
    expect(builderSetup({ ...base, addPlayerId: 'mine' }).draft).toEqual({ teamIds: [ME], assets: [] });
  });

  it('leaves a locked asset out, but brings its team in so the lock shows', () => {
    expect(builderSetup({ ...base, addPlayerId: 'held' }).draft).toEqual({ teamIds: [ME, 'monks'], assets: [] });
    expect(builderSetup({ ...base, addPickId: 'held-pick' }).draft).toEqual({ teamIds: [ME, 'monks'], assets: [] });
  });

  it("rebuilds a counter from the trade's assets, your team first", () => {
    const counter = { assets: [asset('PLAYER', 'theirs', 'monks', ME), asset('PICK', 'my-pick', ME, 'monks'), asset('PLAYER', 'held', 'monks', ME)] };
    const { draft } = builderSetup({ ...base, counter });
    expect(draft.teamIds).toEqual([ME, 'monks']);
    // An asset another live trade now holds can't be in the counter.
    expect(draft.assets).toEqual([asset('PLAYER', 'theirs', 'monks', ME), asset('PICK', 'my-pick', ME, 'monks')]);
  });

  it('ignores a partner that is your own team', () => {
    expect(builderSetup({ ...base, addPickId: 'my-pick', partnerTeamId: ME }).draft).toEqual({ teamIds: [ME], assets: [] });
  });
});
