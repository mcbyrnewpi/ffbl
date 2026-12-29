// Everything the trade builder needs, kept small: one row per rostered player with the facts
// the list shows (position, level, age, prospect rank, one season stat line), never the stored
// MLB profile. The stat line comes straight from Postgres: `jsonb_path_query_first` returns
// only each player's season split, so the server doesn't read every profile either.
import { pickSpot, type PickSpot } from '@/lib/picks';
import { loadDraftSlots } from '@/server/draft/order';
import { Prisma, type Level, type Status } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { canViewTrade, type Viewer } from '@/server/auth';
import { ageOn } from '@/server/roster/stats';
import { statLine } from '@/lib/stat-line';
import type { MovesSettings } from '@/lib/trade-moves';
import { lockView } from './lock-view';
import { loadLeagueState } from '@/server/season/load';
import { deadlinePassed } from '@/server/season/state';

export type BuilderPlayer = {
  id: string;
  teamId: string;
  name: string;
  position: string | null;
  level: Level | null;
  status: Status;
  age: number | null;
  /** "2026 · .284 AVG · 12 HR · .812 OPS"; null with no MLB season. */
  line: string | null;
  /** MLB Pipeline top 100 rank and ETA, when ranked. */
  rank: number | null;
  eta: string | null;
  isTradeLocked: boolean;
  /** The trade holding him, when the viewer may open it. */
  pendingTradeId: string | null;
  /** On the 60-day IL and not yet allowed off it: until when (ISO). He can only be dropped till then. */
  il60Until: string | null;
};

export type BuilderPick = {
  id: string;
  year: number;
  round: number;
  originalTeamId: string;
  currentTeamId: string;
  isTradeLocked: boolean;
  pendingTradeId: string | null;
  /** Where it falls in its draft: saved, estimated, or null for a later draft. */
  spot: PickSpot | null;
};

export type BuilderAsset = { kind: 'PLAYER' | 'PICK'; id: string; fromTeamId: string; toTeamId: string };

export type BuilderData = {
  viewerTeamId: string | null;
  teams: { id: string; name: string }[];
  players: BuilderPlayer[];
  picks: BuilderPick[];
  settings: MovesSettings;
  deadlinePassed: boolean;
  /** The trade being countered, to start from its assets; null when not a counter or not visible. */
  counter: { tradeId: string; assets: BuilderAsset[] } | null;
};

const SEASON = (group: 'hitting' | 'pitching') => `$.stats[*] ? (@.type.displayName == "season" && @.group.displayName == "${group}").splits[0]`;

export async function loadBuilderData(viewer: Viewer | null, opts: { counterTradeId?: string } = {}, now: Date = new Date()): Promise<BuilderData> {
  const counterTrade = opts.counterTradeId
    ? await prisma.trade.findUnique({
        where: { id: opts.counterTradeId },
        select: { id: true, status: true, initiatingTeamId: true, assets: { select: { fromTeamId: true, toTeamId: true, playerId: true, draftPickId: true } } },
      })
    : null;
  const counter = counterTrade && counterTrade.status === 'PENDING' && canViewTrade(viewer, counterTrade) ? counterTrade : null;

  const [teams, picks, settings, locks, league, slots] = await Promise.all([
    prisma.team.findMany({ select: { id: true, name: true }, orderBy: { name: 'asc' } }),
    prisma.draftPick.findMany({
      where: { playerId: null, forfeitedAt: null }, // used and forfeited picks can't be traded
      select: { id: true, year: true, round: true, pickNumber: true, originalOwnerId: true, currentOwnerId: true },
      orderBy: [{ year: 'asc' }, { round: 'asc' }],
    }),
    prisma.leagueSettings.findUnique({ where: { id: 1 } }),
    lockView(viewer, now, counter?.id),
    loadLeagueState(),
    loadDraftSlots(),
  ]);
  const players = await loadPlayerRows({ rostered: true }, locks, now);

  return {
    viewerTeamId: viewer?.teamId ?? null,
    teams,
    players,
    picks: picks.map((k) => ({
      id: k.id,
      year: k.year,
      round: k.round,
      originalTeamId: k.originalOwnerId,
      currentTeamId: k.currentOwnerId,
      isTradeLocked: locks.locked.picks.has(k.id),
      pendingTradeId: locks.pickLink.get(k.id) ?? null,
      spot: pickSpot(k, slots),
    })),
    settings: movesSettings(settings),
    deadlinePassed: deadlinePassed(league, now),
    counter: counter
      ? {
          tradeId: counter.id,
          assets: counter.assets.flatMap((a): BuilderAsset[] =>
            a.fromTeamId && a.toTeamId && (a.playerId || a.draftPickId)
              ? [{ kind: a.playerId ? 'PLAYER' : 'PICK', id: (a.playerId ?? a.draftPickId)!, fromTeamId: a.fromTeamId, toTeamId: a.toTeamId }]
              : [],
          ),
        }
      : null,
  };
}

type LeagueLimits = Pick<Prisma.LeagueSettingsGetPayload<object>, 'mlbLimit' | 'aaaLimit' | 'aaLimit' | 'aLimit' | 'ilLimit' | 'il60Limit' | 'naLimit' | 'enforceRosterLimits'>;

/** The league's roster limits, with the defaults for a league that hasn't saved any. */
export function movesSettings(settings: LeagueLimits | null): MovesSettings {
  return {
    mlbLimit: settings?.mlbLimit ?? 25,
    aaaLimit: settings?.aaaLimit ?? 6,
    aaLimit: settings?.aaLimit ?? 6,
    aLimit: settings?.aLimit ?? 6,
    ilLimit: settings?.ilLimit ?? 5,
    il60Limit: settings?.il60Limit ?? null,
    naLimit: settings?.naLimit ?? 2,
    enforceRosterLimits: settings?.enforceRosterLimits ?? true,
  };
}

/**
 * The builder's player rows: every rostered player, or one team's roster plus some other
 * players (the ones coming to it in a trade). Sorted by last name.
 */
export async function loadPlayerRows(
  scope: { rostered: true } | { teamId: string; ids: string[] },
  locks: Awaited<ReturnType<typeof lockView>>,
  now: Date,
): Promise<BuilderPlayer[]> {
  const where: Prisma.PlayerWhereInput = 'rostered' in scope ? { teamId: { not: null } } : { OR: [{ teamId: scope.teamId }, { id: { in: scope.ids } }] };
  const sqlWhere = 'rostered' in scope ? Prisma.sql`"teamId" IS NOT NULL` : Prisma.sql`("teamId" = ${scope.teamId} OR id = ANY(${scope.ids}))`;

  const [players, seasons] = await Promise.all([
    prisma.player.findMany({
      where,
      select: {
        id: true,
        teamId: true,
        firstName: true,
        lastName: true,
        birthdate: true,
        level: true,
        status: true,
        il60UnlockDate: true,
        prospectRank: true,
        prospectEta: true,
        positions: { select: { abbrev: true } },
      },
      orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
    }),
    prisma.$queryRaw<{ id: string; primaryPosition: string | null; hitting: unknown; pitching: unknown }[]>`
      SELECT id,
        "mlbRawData" -> 'primaryPosition' ->> 'abbreviation' AS "primaryPosition",
        jsonb_path_query_first("mlbRawData", ${SEASON('hitting')}::jsonpath) AS hitting,
        jsonb_path_query_first("mlbRawData", ${SEASON('pitching')}::jsonpath) AS pitching
      FROM "Player"
      WHERE ${sqlWhere} AND "mlbRawData" IS NOT NULL`,
  ]);
  const mlb = new Map(seasons.map((s) => [s.id, s]));

  return players.flatMap((p) => {
    if (!p.teamId) return [];
    const raw = mlb.get(p.id);
    const position = p.positions[0]?.abbrev ?? raw?.primaryPosition ?? null;
    return [
      {
        id: p.id,
        teamId: p.teamId,
        name: `${p.firstName} ${p.lastName}`,
        position,
        level: p.level,
        status: p.status,
        age: p.birthdate ? ageOn(p.birthdate, now) : null,
        line: raw ? statLine({ position, hitting: raw.hitting, pitching: raw.pitching }) : null,
        rank: p.prospectRank,
        eta: p.prospectEta,
        isTradeLocked: locks.locked.players.has(p.id),
        pendingTradeId: locks.playerLink.get(p.id) ?? null,
        il60Until: p.status === 'IL_60' && p.il60UnlockDate && p.il60UnlockDate > now ? p.il60UnlockDate.toISOString() : null,
      },
    ];
  });
}
