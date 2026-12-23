// Placing players who have no level (PLAN R6): drafted players, who join with none, and
// legacy strays. A team's managers (co-managers too) or the commissioner give each one a
// level, several at once or some now and the rest later (owner, 2026-12-23). Each is logged
// as PLACE, never a promotion or demotion, so it never counts toward R4. Eligibility is as
// of the placement date, and limits apply only while the league enforces them.
import type { Level, Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import type { Viewer } from '@/server/auth';
import { badRequest, conflict, forbidden } from '@/server/http';
import { isCommish } from '@/server/roles';
import { summaryRow } from '@/server/trades/summary-rows';
import { tradeTransaction } from '@/server/trades/transaction';
import { logTransaction } from '@/server/transactions/log';
import type { AssetRowData } from '@/components/trades/builder/AssetRow';
import { levelOptions, type LevelOption } from './eligibility';
import { countRoster, type RosterCounts } from './limits';
import { eligibilityFactsFromPlayer } from './stats';

export type Placement = { playerId: string; level: Level };

/** Active players with no level: the ones waiting to be placed. */
const UNPLACED = { status: 'ACTIVE', level: null } satisfies Prisma.PlayerWhereInput;

type Settings = Prisma.LeagueSettingsGetPayload<object> | null;
const levelLimits = (s: Settings) => ({ MLB: s?.mlbLimit ?? null, AAA: s?.aaaLimit ?? null, AA: s?.aaLimit ?? null, A: s?.aLimit ?? null });

export async function placePlayers(viewer: Viewer, teamId: string, placements: Placement[], now: Date = new Date()) {
  if (!isCommish(viewer) && viewer.teamId !== teamId) throw forbidden("You can only place your own team's players.");
  if (placements.length === 0) throw badRequest('Choose a level for at least one player.');
  if (new Set(placements.map((p) => p.playerId)).size !== placements.length) throw badRequest('The same player is in this list twice.');

  return tradeTransaction(now, async (tx) => {
    const players = await tx.player.findMany({ where: { id: { in: placements.map((p) => p.playerId) } } });
    const byId = new Map(players.map((p) => [p.id, p]));

    for (const { playerId, level } of placements) {
      const player = byId.get(playerId);
      if (!player) throw badRequest('A player in this list does not exist.');
      const name = `${player.firstName} ${player.lastName}`;
      if (player.teamId !== teamId) throw conflict(`${name} isn't on this team.`);
      if (player.status !== 'ACTIVE' || player.level !== null) throw conflict(`${name} has already been placed.`);
      const option = levelOptions(eligibilityFactsFromPlayer(player), now).find((o) => o.level === level);
      if (option && !option.ok) throw badRequest(`${name} can't be placed at ${level}: ${option.reason}`);
    }

    const settings = await tx.leagueSettings.findUnique({ where: { id: 1 } });
    if (settings?.enforceRosterLimits) {
      // Count the whole batch at once, and check only the levels it adds to.
      const roster = await tx.player.findMany({ where: { teamId }, select: { id: true, level: true, status: true } });
      const levelFor = new Map(placements.map((p) => [p.playerId, p.level]));
      const counts = countRoster(roster.map((p) => ({ ...p, level: levelFor.get(p.id) ?? p.level })));
      const limits = levelLimits(settings);
      for (const level of new Set(placements.map((p) => p.level))) {
        const limit = limits[level];
        if (limit !== null && counts[level] > limit) throw badRequest(`${level} would be over its limit (${counts[level]}/${limit}).`);
      }
    }

    for (const { playerId, level } of placements) {
      const player = byId.get(playerId)!;
      await tx.player.update({ where: { id: playerId }, data: { level } });
      await logTransaction(tx, {
        type: 'PLACE',
        playerId,
        teamId,
        actorUserId: viewer.id,
        from: { teamId, level: null, status: player.status },
        to: { teamId, level, status: player.status },
        details: `Placed at ${level}`,
      });
    }
  });
}

export type UnplacedView = {
  players: { row: AssetRowData; options: LevelOption[] }[];
  counts: RosterCounts;
  limits: Record<Level, number | null> & { enforced: boolean };
};

/** What the "Drafted, not placed" section and its sheet show for a team. */
export async function loadUnplaced(teamId: string, now: Date = new Date()): Promise<UnplacedView> {
  const [unplaced, roster, settings] = await Promise.all([
    prisma.player.findMany({
      where: { teamId, ...UNPLACED },
      include: { positions: { select: { abbrev: true } } },
      orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
    }),
    prisma.player.findMany({ where: { teamId }, select: { level: true, status: true } }),
    prisma.leagueSettings.findUnique({ where: { id: 1 } }),
  ]);
  return {
    players: unplaced.map((p) => ({
      row: summaryRow({ id: p.id, player: p, draftPick: null, pickNameSnapshot: null }, now),
      options: levelOptions(eligibilityFactsFromPlayer(p), now),
    })),
    counts: countRoster(roster),
    limits: { ...levelLimits(settings), enforced: settings?.enforceRosterLimits ?? true },
  };
}
