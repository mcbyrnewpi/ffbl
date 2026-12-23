import { describe, expect, it } from 'vitest';
import { transactionData } from './log';

describe('transactionData', () => {
  it('records a roster move with who made it and where the player went', () => {
    expect(
      transactionData({
        type: 'DEMOTE',
        playerId: 'p',
        teamId: 'A',
        actorUserId: 'u',
        from: { teamId: 'A', level: 'MLB', status: 'ACTIVE' },
        to: { teamId: 'A', level: 'AAA', status: 'ACTIVE' },
        details: 'Moved from MLB to AAA',
      }),
    ).toEqual({
      type: 'DEMOTE',
      playerId: 'p',
      draftPickId: null,
      tradeId: null,
      teamId: 'A',
      actorUserId: 'u',
      fromTeamId: 'A',
      toTeamId: 'A',
      fromLevel: 'MLB',
      toLevel: 'AAA',
      fromStatus: 'ACTIVE',
      toStatus: 'ACTIVE',
      effectiveAt: null,
      details: 'Moved from MLB to AAA',
    });
  });

  it('leaves out what an entry has no side for: a pick has no level, the system no actor', () => {
    expect(transactionData({ type: 'TRADE', draftPickId: 'k', tradeId: 't', teamId: 'B', from: { teamId: 'A' }, to: { teamId: 'B' }, details: 'x' })).toMatchObject({
      actorUserId: null,
      fromTeamId: 'A',
      toTeamId: 'B',
      fromLevel: null,
      toLevel: null,
      fromStatus: null,
      toStatus: null,
    });
  });

  it('keeps an effective date only when it differs from now', () => {
    const d = new Date('2027-04-20T12:00:00Z');
    expect(transactionData({ type: 'PLACE_ON_IL_60', teamId: 'A', details: '', effectiveAt: d }).effectiveAt).toBe(d);
  });
});
