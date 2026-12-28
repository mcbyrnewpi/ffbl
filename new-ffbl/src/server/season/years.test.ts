import { describe, expect, it } from 'vitest';
import { chooseYear, yearOptions } from './years';

describe('chooseYear', () => {
  it('shows the year asked for when there is something to show', () => {
    expect(chooseYear('2025', [2025, 2026], 2026)).toBe(2025);
  });

  it('falls back to the default for a missing, unknown, or malformed year', () => {
    for (const requested of [undefined, null, '', '1999', 'abc', '2025.5']) expect(chooseYear(requested, [2025, 2026], 2026)).toBe(2026);
  });
});

describe('yearOptions', () => {
  it('lists every year with data plus the default, newest first, without repeats', () => {
    expect(yearOptions([2025, 2026], 2027)).toEqual([2027, 2026, 2025]);
    expect(yearOptions([2026], 2026)).toEqual([2026]);
  });
});
