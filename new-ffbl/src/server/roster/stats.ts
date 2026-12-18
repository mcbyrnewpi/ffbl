// Normalises the player facts the roster rules need. Pure: no database access.

import { MILB_PARENT_MAP } from '@/lib/milb-map';

export type CareerStats = {
  atBats: number;
  inningsPitched: number;
  pitchingGames: number;
  gamesStarted: number;
  /** Pitching appearances that weren't starts. */
  reliefAppearances: number;
  /** Any MLB game, hitting or pitching. */
  hasMlbExperience: boolean;
};

/**
 * What kind of club a player's real-life team is. OTHER is anything that is neither
 * an MLB club nor one of its minor league affiliates: in the offseason that is
 * usually a winter-league club, but it can also be a foreign league.
 */
export type TeamKind = 'MLB' | 'AFFILIATE' | 'OTHER';

export type CurrentTeam = { id: number; name: string; kind: TeamKind };

/** Everything the eligibility rules look at, independent of how a player is stored. */
export type EligibilityFacts = {
  /** False when the player isn't linked to an MLB profile (no `mlbId`), so there's nothing to sync from. */
  hasMlbId: boolean;
  /** False when the player has no stored MLB Stats API data. Normally only true without an `mlbId`. */
  hasMlbData: boolean;
  birthdate: Date | null;
  /** The player's current real-life team from the MLB Stats API, or null if he has none. */
  currentTeam: CurrentTeam | null;
  onRehabAssignment: boolean;
  career: CareerStats;
};

/** MLB Stats API team ids of the 30 MLB clubs. */
export const MLB_CLUB_IDS: ReadonlySet<number> = new Set([
  108, 109, 110, 111, 112, 113, 114, 115, 116, 117, 118, 119, 120, 121, 133, 134, 135, 136, 137, 138, 139, 140, 141, 142,
  143, 144, 145, 146, 147, 158,
]);

export function teamKind(id: number): TeamKind {
  if (MLB_CLUB_IDS.has(id)) return 'MLB';
  if (MILB_PARENT_MAP[id]) return 'AFFILIATE';
  return 'OTHER';
}

/** The league's time zone: a transaction happens on its calendar date in US Eastern time. */
export const LEAGUE_TIME_ZONE = 'America/New_York';

const leagueDateParts = new Intl.DateTimeFormat('en-US', {
  timeZone: LEAGUE_TIME_ZONE,
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
});

/** The calendar date of `instant` in the league's time zone. Month is 0-based, like Date. */
export function leagueDate(instant: Date): { year: number; month: number; day: number } {
  const part = (type: string) => Number(leagueDateParts.formatToParts(instant).find((p) => p.type === type)?.value);
  return { year: part('year'), month: part('month') - 1, day: part('day') };
}

/**
 * Age in whole years on the league date of `asOf`. The birthdate is read in UTC,
 * since birthdates are stored as UTC midnight; the transaction moment is read in
 * Eastern time, so a birthday doesn't tick over at 7-8pm the evening before.
 */
export function ageOn(birthdate: Date, asOf: Date): number {
  const on = leagueDate(asOf);
  let age = on.year - birthdate.getUTCFullYear();
  const beforeBirthday =
    on.month < birthdate.getUTCMonth() || (on.month === birthdate.getUTCMonth() && on.day < birthdate.getUTCDate());
  if (beforeBirthday) age -= 1;
  return age;
}

/** Baseball notation: "50.1" is 50⅓ innings, "50.2" is 50⅔. */
export function parseInningsPitched(ip: string | number | null | undefined): number {
  if (ip === null || ip === undefined || ip === '') return 0;
  const [whole, outs] = String(ip).split('.');
  return (parseInt(whole, 10) || 0) + (parseInt(outs ?? '0', 10) || 0) / 3;
}

type StatSplit = { type?: { displayName?: string }; group?: { displayName?: string }; splits?: { stat?: Record<string, unknown> }[] };

function careerStat(stats: StatSplit[], group: 'hitting' | 'pitching'): Record<string, unknown> | undefined {
  return stats.find((s) => s.type?.displayName === 'career' && s.group?.displayName === group)?.splits?.[0]?.stat;
}

const num = (v: unknown): number => (typeof v === 'number' ? v : Number(v) || 0);

/** Career MLB stats from the stored MLB Stats API payload (`Player.mlbRawData`). */
export function careerStatsFromMlbRaw(raw: unknown): CareerStats {
  const stats = ((raw as { stats?: StatSplit[] } | null)?.stats ?? []) as StatSplit[];
  const hitting = careerStat(stats, 'hitting');
  const pitching = careerStat(stats, 'pitching');

  const pitchingGames = num(pitching?.gamesPlayed);
  const gamesStarted = num(pitching?.gamesStarted);

  return {
    atBats: num(hitting?.atBats),
    inningsPitched: parseInningsPitched((pitching?.inningsPitched ?? pitching?.innings) as string | undefined),
    pitchingGames,
    gamesStarted,
    reliefAppearances: Math.max(0, pitchingGames - gamesStarted),
    hasMlbExperience: num(hitting?.gamesPlayed) > 0 || pitchingGames > 0,
  };
}

type RawPlayer = {
  mlbId?: number | null;
  birthdate?: Date | string | null;
  mlbRawData?: unknown;
};

/** Build the eligibility facts from a stored Player row. */
export function eligibilityFactsFromPlayer(player: RawPlayer): EligibilityFacts {
  const raw = (player.mlbRawData ?? null) as {
    birthDate?: string;
    currentTeam?: { id?: number; name?: string };
    status?: { description?: string };
  } | null;

  const birthSource = player.birthdate ?? raw?.birthDate ?? null;
  const teamId = raw?.currentTeam?.id ?? null;

  return {
    hasMlbId: player.mlbId != null,
    hasMlbData: raw !== null,
    birthdate: birthSource ? new Date(birthSource) : null,
    currentTeam:
      teamId === null ? null : { id: teamId, name: raw?.currentTeam?.name ?? `team ${teamId}`, kind: teamKind(teamId) },
    onRehabAssignment: Boolean(raw?.status?.description?.toLowerCase().includes('rehab')),
    career: careerStatsFromMlbRaw(raw),
  };
}
