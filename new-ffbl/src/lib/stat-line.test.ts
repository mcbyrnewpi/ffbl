import { describe, expect, it } from 'vitest';
import { statLine } from './stat-line';

const hitting = { season: '2026', stat: { avg: '.284', homeRuns: 12, ops: '.812' } };
const pitching = { season: '2026', stat: { era: '3.41', inningsPitched: '142.1', strikeOuts: 151 } };

describe('statLine', () => {
  it("gives a hitter's season line, with its season", () => {
    expect(statLine({ position: 'SS', hitting, pitching: null })).toBe('2026 · .284 AVG · 12 HR · .812 OPS');
  });

  it("gives a pitcher's season line", () => {
    expect(statLine({ position: 'SP', hitting: null, pitching })).toBe('2026 · 3.41 ERA · 142.1 IP · 151 K');
    expect(statLine({ position: 'RP', hitting, pitching })).toBe('2026 · 3.41 ERA · 142.1 IP · 151 K');
  });

  it('uses whichever line there is when the position would expect the other', () => {
    expect(statLine({ position: 'P', hitting, pitching: null })).toBe('2026 · .284 AVG · 12 HR · .812 OPS');
    expect(statLine({ position: 'TWP', hitting: null, pitching })).toBe('2026 · 3.41 ERA · 142.1 IP · 151 K');
  });

  it('is null with no MLB season, or a split without the numbers', () => {
    expect(statLine({ position: 'OF', hitting: null, pitching: null })).toBeNull();
    expect(statLine({ position: 'OF', hitting: { season: '2026', stat: {} }, pitching: null })).toBeNull();
    expect(statLine({ position: 'OF', hitting: 'garbage', pitching: null })).toBeNull();
  });
});
