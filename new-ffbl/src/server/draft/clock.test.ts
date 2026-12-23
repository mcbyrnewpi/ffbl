import { describe, expect, it } from 'vitest';
import { clockState } from './clock';

const pick = (id: string, pickNumber: number | null, playerId: string | null = null, forfeitedAt: Date | null = null) => ({ id, pickNumber, playerId, forfeitedAt });
const docked = new Date('2027-06-01T00:00:00Z');

describe('clockState', () => {
  it('puts the earliest unused pick on the clock, whatever order they come in', () => {
    expect(clockState([pick('c', 3), pick('a', 1, 'p1'), pick('b', 2)])).toEqual({ kind: 'on', pick: pick('b', 2) });
  });

  it('is complete when every pick is used', () => {
    expect(clockState([pick('a', 1, 'p1'), pick('b', 2, 'p2')])).toEqual({ kind: 'complete' });
  });

  it('has no clock until every pick has an overall number', () => {
    expect(clockState([pick('a', 1), pick('b', null)])).toEqual({ kind: 'unordered' });
  });

  it('skips a forfeited pick', () => {
    expect(clockState([pick('a', 1, 'p1'), pick('b', 2, null, docked), pick('c', 3)])).toEqual({ kind: 'on', pick: pick('c', 3) });
  });

  it('is complete when the only picks left are forfeited', () => {
    expect(clockState([pick('a', 1, 'p1'), pick('b', 2, null, docked)])).toEqual({ kind: 'complete' });
  });

  it('has no clock with no picks', () => {
    expect(clockState([])).toEqual({ kind: 'unordered' });
  });
});
