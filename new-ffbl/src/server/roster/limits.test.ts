import { describe, expect, it } from 'vitest';
import { checkLimits, countRoster, type LimitSettings } from './limits';

const SETTINGS: LimitSettings = { mlbLimit: 25, aaaLimit: 6, aaLimit: 6, aLimit: 6, ilLimit: 5, il60Limit: null, naLimit: 2 };

const many = (n: number, level: string | null, status = 'ACTIVE') => Array.from({ length: n }, () => ({ level, status }));

describe('countRoster', () => {
  it('counts only ACTIVE players toward a level', () => {
    const counts = countRoster([...many(6, 'AAA'), ...many(1, 'AAA', 'IL'), ...many(2, null, 'NA')]);
    expect(counts.AAA).toBe(6);
    expect(counts.IL).toBe(1);
    expect(counts.NA).toBe(2);
  });

  it('ignores unplaced active players and retired players', () => {
    const counts = countRoster([...many(2, null), ...many(1, 'MLB', 'RETIRED')]);
    expect(counts).toEqual({ MLB: 0, AAA: 0, AA: 0, A: 0, IL: 0, IL_60: 0, NA: 0 });
  });
});

describe('checkLimits', () => {
  it('passes at exactly the limit', () => {
    expect(checkLimits(countRoster(many(6, 'AAA')), SETTINGS)).toEqual([]);
  });

  it('fails one over the limit', () => {
    expect(checkLimits(countRoster(many(7, 'AAA')), SETTINGS)).toEqual(['AAA is over its limit (7/6).']);
  });

  it('treats a null 60-day IL limit as unlimited', () => {
    expect(checkLimits(countRoster(many(30, 'MLB', 'IL_60')), SETTINGS)).toEqual([]);
  });
});
