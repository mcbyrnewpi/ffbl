import { describe, expect, it } from 'vitest';
import { checkMoves, il60UnlockDate, type MovePlayer } from './moves';
import type { CorrespondingMoves } from './schemas';

const NOW = new Date('2027-01-10T17:00:00Z'); // noon Eastern
const DAY = 24 * 60 * 60 * 1000;

const bornForAge = (age: number) => new Date(Date.UTC(2027 - age, 0, 1));

/** On team A, linked, 20 years old and with no MLB experience: eligible at every level. */
const player = (id: string, overrides: Partial<MovePlayer> = {}): MovePlayer => ({
  id,
  firstName: 'Player',
  lastName: id,
  teamId: 'A',
  level: 'MLB',
  status: 'ACTIVE',
  il60UnlockDate: null,
  mlbId: 1,
  birthdate: bornForAge(20),
  mlbRawData: { currentTeam: { id: 147, name: 'New York Yankees' } },
  ...overrides,
});

/** Too old and too experienced for any minor league level. */
const veteran = {
  birthdate: bornForAge(35),
  mlbRawData: {
    currentTeam: { id: 147, name: 'New York Yankees' },
    stats: [{ type: { displayName: 'career' }, group: { displayName: 'hitting' }, splits: [{ stat: { atBats: 5000, gamesPlayed: 1400 } }] }],
  },
};

const moves = (m: Partial<CorrespondingMoves>): CorrespondingMoves => ({ drops: [], levelChanges: [], statusChanges: [], ...m });

const check = (m: Partial<CorrespondingMoves>, players: MovePlayer[], tradedPlayerIds: string[] = []) =>
  checkMoves({ teamId: 'A', moves: moves(m), players, tradedPlayerIds: new Set(tradedPlayerIds), now: NOW });

describe('checkMoves: whose players', () => {
  it("allows moves on the team's own players", () => {
    const m = { drops: ['p1'], levelChanges: [{ playerId: 'p2', newLevel: 'AAA' as const }], statusChanges: [{ playerId: 'p3', newStatus: 'IL' as const }] };
    expect(check(m, [player('p1'), player('p2'), player('p3')])).toBeNull();
  });

  it("refuses another team's player, a free agent, and a player who doesn't exist", () => {
    expect(check({ drops: ['p1'] }, [player('p1', { teamId: 'B' })])).toMatch(/Player p1 is not on the roster/);
    expect(check({ drops: ['p1'] }, [player('p1', { teamId: null })])).toMatch(/not on the roster/);
    expect(check({ drops: ['nope'] }, [])).toMatch(/does not exist/);
  });

  it('refuses a player who is in the trade itself', () => {
    expect(check({ drops: ['p1'] }, [player('p1')], ['p1'])).toMatch(/part of this trade/);
  });
});

describe('checkMoves: conflicting moves', () => {
  const p = [player('p1')];

  it('refuses a drop combined with another move, and the same kind of move twice', () => {
    expect(check({ drops: ['p1', 'p1'] }, p)).toMatch(/more than one/);
    expect(check({ drops: ['p1'], levelChanges: [{ playerId: 'p1', newLevel: 'AAA' }] }, p)).toMatch(/more than one/);
    expect(check({ drops: ['p1'], statusChanges: [{ playerId: 'p1', newStatus: 'IL' }] }, p)).toMatch(/more than one/);
    expect(check({ levelChanges: [{ playerId: 'p1', newLevel: 'AAA' }, { playerId: 'p1', newLevel: 'AA' }] }, p)).toMatch(/more than one/);
    expect(check({ statusChanges: [{ playerId: 'p1', newStatus: 'IL' }, { playerId: 'p1', newStatus: 'NA' }] }, p)).toMatch(/more than one/);
  });

  it('allows one level change together with one status change (activate and send down)', () => {
    const m = { levelChanges: [{ playerId: 'p1', newLevel: 'AAA' as const }], statusChanges: [{ playerId: 'p1', newStatus: 'ACTIVE' as const }] };
    expect(check(m, [player('p1', { status: 'IL' })])).toBeNull();
  });
});

describe('checkMoves: eligibility', () => {
  it('refuses a level the player is not eligible for, with the reason', () => {
    const vet = player('p1', veteran);
    expect(check({ levelChanges: [{ playerId: 'p1', newLevel: 'AAA' }] }, [vet])).toMatch(/Player p1 can't move to AAA: .*age limit/);
    expect(check({ levelChanges: [{ playerId: 'p1', newLevel: 'MLB' }] }, [{ ...vet, level: 'AAA' }])).toBeNull();
  });

  it('refuses a player with no level yet', () => {
    expect(check({ levelChanges: [{ playerId: 'p1', newLevel: 'MLB' }] }, [player('p1', { level: null })])).toMatch(/no roster level/);
  });

  it.each(['IL', 'NA', 'IL_60'] as const)('re-checks a grandfathered minor leaguer activated from %s', (status) => {
    const vet = player('p1', { ...veteran, level: 'AAA', status });
    expect(check({ statusChanges: [{ playerId: 'p1', newStatus: 'ACTIVE' }] }, [vet])).toMatch(/can't be activated at AAA/);
    expect(check({ statusChanges: [{ playerId: 'p1', newStatus: 'ACTIVE' }] }, [{ ...vet, level: 'MLB' }])).toBeNull();
  });

  it('checks an activation at the new level when the level changes too', () => {
    const vet = player('p1', { ...veteran, level: 'AAA', status: 'IL' });
    const m = { levelChanges: [{ playerId: 'p1', newLevel: 'MLB' as const }], statusChanges: [{ playerId: 'p1', newStatus: 'ACTIVE' as const }] };
    expect(check(m, [vet])).toBeNull();
  });

  it('leaves grandfathered players alone when they are dropped or placed on a list', () => {
    const vet = player('p1', { ...veteran, level: 'AAA' });
    expect(check({ drops: ['p1'] }, [vet])).toBeNull();
    expect(check({ statusChanges: [{ playerId: 'p1', newStatus: 'IL' }] }, [vet])).toBeNull();
  });
});

describe('checkMoves: 60-day IL', () => {
  const serving = player('p1', { status: 'IL_60', il60UnlockDate: new Date(NOW.getTime() + DAY) });

  it('refuses any move but a drop before the unlock date', () => {
    expect(check({ statusChanges: [{ playerId: 'p1', newStatus: 'ACTIVE' }] }, [serving])).toMatch(/60-day IL until/);
    expect(check({ levelChanges: [{ playerId: 'p1', newLevel: 'AAA' }] }, [serving])).toMatch(/60-day IL until/);
    expect(check({ drops: ['p1'] }, [serving])).toBeNull();
  });

  it('allows activation from the unlock date on', () => {
    expect(check({ statusChanges: [{ playerId: 'p1', newStatus: 'ACTIVE' }] }, [{ ...serving, il60UnlockDate: NOW }])).toBeNull();
  });

  it('unlocks exactly 60 days after placement', () => {
    expect(il60UnlockDate(NOW).getTime() - NOW.getTime()).toBe(60 * DAY);
  });
});
