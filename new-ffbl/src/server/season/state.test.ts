import { describe, expect, it } from 'vitest';
import { deadlinePassed, leagueState } from './state';

const settings = { activeSeason: 2027, currentSeason: 2026, tradeDeadline: null, isDraftOpen: false, enforceRosterLimits: false };
const season = { year: 2027, phase: 'OFFSEASON' as const, complianceDate: null, tradeDeadline: new Date('2027-08-01T04:00:00Z'), startedAt: null, endedAt: null };

describe('leagueState', () => {
  it('reads the active season: its draft comes before its regular season', () => {
    expect(leagueState(settings, season)).toMatchObject({ activeSeason: 2027, phase: 'OFFSEASON', draftYear: 2027, tradeDeadline: season.tradeDeadline });
  });

  it('shows last season’s standings until this season starts', () => {
    expect(leagueState(settings, season).standingsYear).toBe(2026);
    expect(leagueState(settings, { ...season, phase: 'POST_COMPLIANCE' }).standingsYear).toBe(2026);
    expect(leagueState(settings, { ...season, phase: 'REGULAR_SEASON' }).standingsYear).toBe(2027);
  });

  it('keeps the commissioner switches as they are', () => {
    expect(leagueState({ ...settings, isDraftOpen: true, enforceRosterLimits: true }, season)).toMatchObject({ draftOpen: true, limitsEnforced: true });
  });

  it('before the backfill, works as the old settings did', () => {
    const old = { ...settings, activeSeason: null, tradeDeadline: new Date('2026-08-01T04:00:00Z') };
    expect(leagueState(old, null)).toMatchObject({ activeSeason: 2027, phase: 'OFFSEASON', draftYear: 2027, standingsYear: 2026, tradeDeadline: old.tradeDeadline });
  });
});

describe('deadlinePassed', () => {
  const state = leagueState(settings, season);
  it('is false with no deadline, and true only after it', () => {
    expect(deadlinePassed({ ...state, tradeDeadline: null }, new Date('2030-01-01'))).toBe(false);
    expect(deadlinePassed(state, new Date('2027-08-01T03:59:59Z'))).toBe(false);
    expect(deadlinePassed(state, new Date('2027-08-01T04:00:01Z'))).toBe(true);
  });
});
