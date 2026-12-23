import { describe, expect, it } from 'vitest';
import { heldLine, heldView, movesDue } from './held-view';

const NAMES = { A: 'Bridge Four', B: 'Bullet Club' };
const approval = (teamId: string, status: string, blockedAt: Date | null = null, correspondingMoves: unknown = null) => ({ teamId, status, blockedAt, correspondingMoves });

describe('heldView', () => {
  it('is not held while a team has yet to approve', () => {
    expect(heldView('PENDING', [approval('A', 'APPROVED'), approval('B', 'PENDING')], NAMES, 'B')).toMatchObject({ held: false, waitingOn: [] });
  });

  it('names the teams it is waiting on, and whether the viewer is one', () => {
    const view = heldView('PENDING', [approval('A', 'APPROVED', new Date(), { drops: ['p1'] }), approval('B', 'APPROVED')], NAMES, 'A');
    expect(view).toMatchObject({ held: true, waitingOn: ['Bridge Four'], ownStuck: true });
    expect(heldView('PENDING', [approval('A', 'APPROVED', new Date()), approval('B', 'APPROVED')], NAMES, 'B').ownStuck).toBe(false);
  });

  it('says who let an expired trade lapse', () => {
    expect(heldView('EXPIRED', [approval('A', 'APPROVED', new Date()), approval('B', 'APPROVED')], NAMES, 'B')).toMatchObject({ held: false, lapsedBy: ['Bridge Four'] });
    expect(heldView('EXPIRED', [approval('A', 'APPROVED'), approval('B', 'PENDING')], NAMES, 'B').lapsedBy).toEqual([]);
  });
});

describe('heldLine', () => {
  it('says the trade is approved and who it waits on, briefly', () => {
    expect(heldLine({ waitingOn: ['Bridge Four'], ownStuck: true })).toBe('Approved · waiting on your roster moves');
    expect(heldLine({ waitingOn: ['Bridge Four'], ownStuck: false })).toBe('Approved · waiting on roster moves from Bridge Four');
    expect(heldLine({ waitingOn: ['Bridge Four', 'Bullet Club'], ownStuck: false })).toBe('Approved · waiting on roster moves from Bridge Four and Bullet Club');
    expect(heldLine({ waitingOn: [], ownStuck: false })).toBe('Approved · waiting on roster moves');
  });
});

describe('movesDue', () => {
  const expires = new Date('2027-01-11T12:00:00Z');
  it('is when the offer expires, or the trade deadline if that comes first', () => {
    expect(movesDue(expires, null)).toEqual(expires);
    expect(movesDue(expires, new Date('2027-01-12T00:00:00Z'))).toEqual(expires);
    expect(movesDue(expires, new Date('2027-01-11T04:00:00Z'))).toEqual(new Date('2027-01-11T04:00:00Z'));
    expect(movesDue(null, null)).toBeNull();
  });
});
