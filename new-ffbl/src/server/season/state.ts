// Where the league is in its year (step 5b): one place that answers "which season, which phase,
// which draft, is the trade deadline past". Read league state through here, never from
// LeagueSettings.currentSeason or LeagueSettings.tradeDeadline directly.
//
// The commissioner moves the phase on with buttons (Start compliance, Start season, End season);
// nothing here changes on a date. "Enforce roster limits" and "Draft open" stay commissioner
// switches. Pure: loading is in load.ts.
import type { SeasonPhase } from '@prisma/client';

export type SettingsFields = { activeSeason: number | null; currentSeason: number; tradeDeadline: Date | null; isDraftOpen: boolean; enforceRosterLimits: boolean };
export type SeasonFields = { year: number; phase: SeasonPhase; complianceDate: Date | null; tradeDeadline: Date | null; startedAt: Date | null; endedAt: Date | null };

export type LeagueState = {
  activeSeason: number;
  phase: SeasonPhase;
  /** The draft that belongs to the active season (it's held before its regular season). */
  draftYear: number;
  /** The standings to show by default: last season's until this one starts. */
  standingsYear: number;
  tradeDeadline: Date | null;
  complianceDate: Date | null;
  draftOpen: boolean;
  limitsEnforced: boolean;
};

export function leagueState(settings: SettingsFields, season: SeasonFields | null): LeagueState {
  // Before the 5b.1 backfill there's no active season: the old settings meant "currentSeason has
  // finished and the next draft is currentSeason + 1", which is the next season's offseason.
  const legacy = settings.activeSeason === null || !season;
  const activeSeason = settings.activeSeason ?? settings.currentSeason + 1;
  const phase: SeasonPhase = legacy ? 'OFFSEASON' : season.phase;
  return {
    activeSeason,
    phase,
    draftYear: activeSeason,
    standingsYear: phase === 'REGULAR_SEASON' ? activeSeason : activeSeason - 1,
    tradeDeadline: legacy ? settings.tradeDeadline : season.tradeDeadline,
    complianceDate: legacy ? null : season.complianceDate,
    draftOpen: settings.isDraftOpen,
    limitsEnforced: settings.enforceRosterLimits,
  };
}

export const deadlinePassed = (state: Pick<LeagueState, 'tradeDeadline'>, now: Date) => Boolean(state.tradeDeadline && now > state.tradeDeadline);

/**
 * The offseason roster cap is a check on the compliance date, not a running limit. After it,
 * through the draft, managers can't add free agents, so the pool stays put for the draft; drops,
 * trades (which may take a team past the cap), level moves, and placing draftees all still work
 * (owner, 2026-12-28). The commissioner isn't held to it.
 */
export const addsClosed = (phase: SeasonPhase) => phase === 'POST_COMPLIANCE';
export const ADDS_CLOSED_MESSAGE = 'Adds are closed until the season starts. Drops, trades, and level moves still work.';
