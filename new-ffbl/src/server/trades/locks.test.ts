import { describe, expect, it } from 'vitest';
import { computeLocks, type LockTrade } from './locks';

const NOW = new Date('2027-01-10T12:00:00Z');

function trade(overrides: Partial<LockTrade> = {}): LockTrade {
  return {
    status: 'PENDING',
    expiresAt: null,
    assets: [
      { fromTeamId: 'A', playerId: 'pA', draftPickId: null },
      { fromTeamId: 'A', playerId: null, draftPickId: 'kA' },
      { fromTeamId: 'B', playerId: 'pB', draftPickId: null },
    ],
    approvals: [
      { teamId: 'A', status: 'APPROVED', correspondingMoves: null },
      { teamId: 'B', status: 'PENDING', correspondingMoves: null },
    ],
    ...overrides,
  };
}

describe('computeLocks', () => {
  it("locks only the assets of teams that have approved", () => {
    const { players, picks } = computeLocks([trade()], NOW);
    expect([...players]).toEqual(['pA']);
    expect([...picks]).toEqual(['kA']);
  });

  it('locks the corresponding-move players of an approved team', () => {
    const t = trade({
      approvals: [
        { teamId: 'A', status: 'APPROVED', correspondingMoves: { drops: ['d1'], levelChanges: [{ playerId: 'l1', newLevel: 'AAA' }] } },
        { teamId: 'B', status: 'PENDING', correspondingMoves: null },
      ],
    });
    expect(computeLocks([t], NOW).players).toEqual(new Set(['pA', 'd1', 'l1']));
  });

  it('ignores moves on approvals that are not approved', () => {
    const t = trade({
      approvals: [
        { teamId: 'A', status: 'APPROVED', correspondingMoves: null },
        { teamId: 'B', status: 'REJECTED', correspondingMoves: { drops: ['d2'] } },
      ],
    });
    expect(computeLocks([t], NOW).players.has('d2')).toBe(false);
  });

  it('locks nothing for closed trades', () => {
    for (const status of ['PROCESSED', 'CANCELLED', 'EXPIRED']) {
      const { players, picks } = computeLocks([trade({ status })], NOW);
      expect(players.size + picks.size).toBe(0);
    }
  });

  it('locks nothing once a pending trade is past its expiry, even before it is marked EXPIRED', () => {
    const expired = trade({ expiresAt: new Date('2027-01-10T11:59:59Z') });
    const live = trade({ expiresAt: new Date('2027-01-10T12:00:01Z') });
    expect(computeLocks([expired], NOW).players.size).toBe(0);
    expect(computeLocks([live], NOW).players.size).toBe(1);
  });

  it('keeps an asset locked while any live trade holds it', () => {
    const held = trade();
    const cancelled = trade({ status: 'CANCELLED' });
    expect(computeLocks([cancelled, held], NOW).players.has('pA')).toBe(true);
  });

  it('tolerates stored moves that are JSON null or malformed', () => {
    const t = trade({
      approvals: [
        { teamId: 'A', status: 'APPROVED', correspondingMoves: 'garbage' },
        { teamId: 'B', status: 'APPROVED', correspondingMoves: null },
      ],
    });
    expect(computeLocks([t], NOW).players).toEqual(new Set(['pA', 'pB']));
  });
});
