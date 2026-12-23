import { describe, expect, it } from 'vitest';
import { cancelNotice } from './cancel-notice';

const pick = (name: string, state: { used?: boolean; forfeited?: boolean } = {}) => ({
  pickNameSnapshot: name,
  draftPick: { playerId: state.used ? 'p1' : null, forfeitedAt: state.forfeited ? new Date() : null },
});

describe('cancelNotice', () => {
  it('names the pick used in the draft', () => {
    expect(
      cancelNotice({ cancelReason: 'PICK_USED', cancelledByTeam: { name: 'Bullet Club' }, assets: [pick("Chinballs's 2027 2nd"), pick("Bullet Club's 2027 1st", { used: true })] }),
    ).toBe("Bullet Club used Bullet Club's 2027 1st in the draft.");
  });

  it('names the forfeited pick', () => {
    expect(cancelNotice({ cancelReason: 'PICK_FORFEITED', cancelledByTeam: { name: 'Bullet Club' }, assets: [pick("Bullet Club's 2027 1st", { forfeited: true })] })).toBe(
      "Bullet Club's 2027 1st was forfeited by the commissioner.",
    );
  });

  it('still reads well when the pick has since been undone or restored', () => {
    expect(cancelNotice({ cancelReason: 'PICK_USED', cancelledByTeam: { name: 'Bullet Club' }, assets: [pick('x')] })).toBe('Bullet Club used a pick in this offer in the draft.');
    expect(cancelNotice({ cancelReason: 'PICK_FORFEITED', cancelledByTeam: null, assets: [] })).toBe('A pick in this offer was forfeited by the commissioner.');
  });

  it('keeps the trade wording for an asset committed to another trade', () => {
    expect(cancelNotice({ cancelReason: 'ASSET_UNAVAILABLE', cancelledByTeam: { name: 'Bullet Club' }, assets: [] })).toBe(
      'Bullet Club committed a player or pick in this offer to another trade.',
    );
  });

  it('has nothing to say for cancellations a person chose', () => {
    expect(cancelNotice({ cancelReason: 'DECLINED', cancelledByTeam: { name: 'Bullet Club' }, assets: [] })).toBeNull();
    expect(cancelNotice({ cancelReason: null, cancelledByTeam: null, assets: [] })).toBeNull();
  });
});
