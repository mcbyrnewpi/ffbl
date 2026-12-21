import { describe, expect, it } from 'vitest';
import { heldView } from './held-view';

const NAMES = { A: 'Bridge Four', B: 'Bullet Club' };
const approval = (teamId: string, status: string, blockedAt: Date | null = null, correspondingMoves: unknown = null) => ({ teamId, status, blockedAt, correspondingMoves });

describe('heldView', () => {
  it('is not held while a team has yet to approve', () => {
    expect(heldView('PENDING', [approval('A', 'APPROVED'), approval('B', 'PENDING')], NAMES, 'B')).toMatchObject({ held: false, waitingOn: [] });
  });

  it('names the teams it is waiting on, and whether the viewer is one', () => {
    const view = heldView('PENDING', [approval('A', 'APPROVED', new Date(), { drops: ['p1'] }), approval('B', 'APPROVED')], NAMES, 'A');
    expect(view).toMatchObject({ held: true, waitingOn: ['Bridge Four'], ownStuck: true });
    expect(view.ownMoves.drops).toEqual(['p1']);
    expect(heldView('PENDING', [approval('A', 'APPROVED', new Date()), approval('B', 'APPROVED')], NAMES, 'B').ownStuck).toBe(false);
  });

  it('says who let an expired trade lapse', () => {
    expect(heldView('EXPIRED', [approval('A', 'APPROVED', new Date()), approval('B', 'APPROVED')], NAMES, 'B')).toMatchObject({ held: false, lapsedBy: ['Bridge Four'] });
    expect(heldView('EXPIRED', [approval('A', 'APPROVED'), approval('B', 'PENDING')], NAMES, 'B').lapsedBy).toEqual([]);
  });
});
