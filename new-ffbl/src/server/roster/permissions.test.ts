import { describe, expect, it } from 'vitest';
import { playerChangeRefusal } from './permissions';

const manager = (teamId: string | null, role: 'OWNER' | 'ADMIN' = 'OWNER') => ({ id: 'u', role, teamId, isPrimaryManager: false });
const commish = { id: 'c', role: 'COMMISH' as const, teamId: null, isPrimaryManager: false };
const ours = { teamId: 'A', level: 'MLB', status: 'ACTIVE', mlbId: 1 };
const theirs = { ...ours, teamId: 'B' };
const freeAgent = { ...ours, teamId: null };

describe('playerChangeRefusal', () => {
  it("lets a manager, co-managers included, move his own team's players", () => {
    expect(playerChangeRefusal(manager('A'), ours, { ...ours, level: 'AAA' })).toBeNull();
    expect(playerChangeRefusal(manager('A'), ours, { ...ours, status: 'IL' })).toBeNull();
    expect(playerChangeRefusal(manager('A'), ours, { ...ours, teamId: null })).toBeNull(); // drop
  });

  it("refuses another team's players", () => {
    expect(playerChangeRefusal(manager('A'), theirs, { ...theirs, teamId: null })).toMatch(/your own team's players/);
    expect(playerChangeRefusal(manager('A'), theirs, { ...theirs, teamId: 'A' })).toMatch(/your own team's players/);
    expect(playerChangeRefusal(manager('A'), theirs, { ...theirs, level: 'AAA' })).toMatch(/your own team's players/);
  });

  it('refuses sending your player to another team: that takes a trade', () => {
    expect(playerChangeRefusal(manager('A'), ours, { ...ours, teamId: 'B' })).toMatch(/takes a trade/);
  });

  it('lets a manager claim a free agent onto his own team only', () => {
    expect(playerChangeRefusal(manager('A'), freeAgent, { ...freeAgent, teamId: 'A' })).toBeNull();
    expect(playerChangeRefusal(manager('A'), freeAgent, { ...freeAgent, teamId: 'B' })).toMatch(/free agents to your own team/);
  });

  it("lets a manager link his own players and free agents, not other teams' players", () => {
    expect(playerChangeRefusal(manager('A'), { ...ours, mlbId: null }, ours)).toBeNull();
    expect(playerChangeRefusal(manager('A'), { ...freeAgent, mlbId: null }, freeAgent)).toBeNull();
    expect(playerChangeRefusal(manager('A'), { ...theirs, mlbId: null }, theirs)).toMatch(/link your own team's players and free agents/);
  });

  it('leaves changing or removing an existing link to the commissioner', () => {
    expect(playerChangeRefusal(manager('A'), ours, { ...ours, mlbId: 2 })).toMatch(/up to the commissioner/);
    expect(playerChangeRefusal(manager('A'), ours, { ...ours, mlbId: null })).toMatch(/up to the commissioner/);
    expect(playerChangeRefusal(commish, ours, { ...ours, mlbId: null })).toBeNull();
  });

  it('refuses a user with no team', () => {
    expect(playerChangeRefusal(manager(null), freeAgent, { ...freeAgent, teamId: 'A' })).toMatch(/team managers/);
  });

  it('lets the commissioner change anything', () => {
    expect(playerChangeRefusal(commish, theirs, { ...theirs, teamId: 'A' })).toBeNull();
    expect(playerChangeRefusal(manager(null, 'ADMIN'), theirs, { ...theirs, mlbId: 9 })).toBeNull();
  });

  it('has nothing to refuse when nothing changes', () => {
    expect(playerChangeRefusal(manager('A'), theirs, theirs)).toBeNull();
  });

  describe('after the compliance date (POST_COMPLIANCE, 5b)', () => {
    const frozen = 'POST_COMPLIANCE' as const;
    const draftee = { ...ours, level: null, mlbId: null };

    it('freezes adds, drops, level and list moves for managers', () => {
      for (const next of [{ ...ours, level: 'AAA' }, { ...ours, status: 'IL' }, { ...ours, teamId: null }]) {
        expect(playerChangeRefusal(manager('A'), ours, next, frozen)).toMatch(/Rosters are frozen until the season starts/);
      }
      expect(playerChangeRefusal(manager('A'), freeAgent, { ...freeAgent, teamId: 'A' }, frozen)).toMatch(/frozen/);
    });

    it('still lets a manager place a drafted player and link an MLB profile', () => {
      expect(playerChangeRefusal(manager('A'), draftee, { ...draftee, level: 'AA' }, frozen)).toBeNull();
      expect(playerChangeRefusal(manager('A'), draftee, { ...draftee, mlbId: 7 }, frozen)).toBeNull();
    });

    it("doesn't apply to the commissioner, or in the other phases", () => {
      expect(playerChangeRefusal(commish, ours, { ...ours, teamId: null }, frozen)).toBeNull();
      expect(playerChangeRefusal(manager('A'), ours, { ...ours, teamId: null }, 'OFFSEASON')).toBeNull();
      expect(playerChangeRefusal(manager('A'), ours, { ...ours, teamId: null }, 'REGULAR_SEASON')).toBeNull();
    });

    it("still names the real problem with another team's player first", () => {
      expect(playerChangeRefusal(manager('A'), theirs, { ...theirs, teamId: null }, frozen)).toMatch(/your own team's players/);
    });
  });
});
