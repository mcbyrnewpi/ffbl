import { describe, expect, it } from 'vitest';
import { classifyMove } from './moves';

const spot = (teamId: string | null, level: string | null, status = 'ACTIVE') => ({ teamId, level, status });

describe('classifyMove', () => {
  it('treats a first placement at a level as PLACE, never a demotion', () => {
    expect(classifyMove(spot('t1', null), spot('t1', 'A'))).toBe('PLACE');
  });

  it('MLB to AAA is a demotion', () => {
    expect(classifyMove(spot('t1', 'MLB'), spot('t1', 'AAA'))).toBe('DEMOTE');
  });

  it('A to AA is a promotion', () => {
    expect(classifyMove(spot('t1', 'A'), spot('t1', 'AA'))).toBe('PROMOTE');
  });

  it('activating from NA onto a level is an activation, not a placement', () => {
    expect(classifyMove(spot('t1', null, 'NA'), spot('t1', 'AAA'))).toBe('ACTIVATE_FROM_NA');
  });

  it('going onto the IL keeps the level and is an IL placement', () => {
    expect(classifyMove(spot('t1', 'MLB'), spot('t1', 'MLB', 'IL'))).toBe('PLACE_ON_IL');
  });

  it('team changes win: add, drop, trade', () => {
    expect(classifyMove(spot(null, null), spot('t1', 'AAA'))).toBe('ADD');
    expect(classifyMove(spot('t1', 'AAA'), spot(null, null))).toBe('DROP');
    expect(classifyMove(spot('t1', 'MLB'), spot('t2', 'AAA'))).toBe('TRADE');
  });

  it('returns null when nothing changed', () => {
    expect(classifyMove(spot('t1', 'AA'), spot('t1', 'AA'))).toBeNull();
  });
});
