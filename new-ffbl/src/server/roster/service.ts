// One roster move: a player's team, level or list, or his MLB link, as the roster menus ask for
// it (add a free agent, drop, promote, demote, IL, NA, activate, retire, link). The route only
// reads the session and the body; every rule lives here, in this order:
//   1. who may make the change (permissions.ts)
//   2. a new MLB link: fetched from MLB, and checked against the player (mlb/link-check.ts)
//   3. the 60-day IL lock, and a level for anyone coming off a list
//   4. minor league eligibility for the level he's moving to (eligibility.ts; only the moving
//      player is checked, others are grandfathered, PLAN R5)
//   5. inside the trade lock: he hasn't changed meanwhile, isn't promised in a trade (T7), and
//      the list or level he's joining has room (limits.ts, the same counting trades use, R2)
// then the update and its Transaction (and a LINK_MLB entry for a new link), together.
import { Prisma, type Level, type Status, type TransType } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import type { Viewer } from '@/server/auth';
import { isCommish } from '@/server/roles';
import { badRequest, conflict, forbidden, notFound } from '@/server/http';
import { fetchMlbProfile } from '@/server/mlb/profile';
import { linkMismatch } from '@/server/mlb/link-check';
import { mlbName } from '@/server/mlb/names';
import { assertNotCommitted } from '@/server/trades/commitments';
import { logTransaction } from '@/server/transactions/log';
import { tradeTransaction } from '@/server/trades/transaction';
import { checkLevelEligibility, isMinorLevel } from './eligibility';
import { countRoster, type RosterCounts } from './limits';
import { classifyMove } from './moves';
import { playerChangeRefusal } from './permissions';
import { eligibilityFactsFromPlayer } from './stats';
import { loadLeagueState } from '@/server/season/load';

export type MoveInput = {
  playerId: string;
  teamId?: string | null;
  level?: Level | null;
  status?: Status;
  mlbId?: number | null;
  /** For a 60-day IL placement: the day it counts from, "YYYY-MM-DD". */
  retroactiveDate?: string;
};

const ON_A_LIST: readonly Status[] = ['IL', 'IL_60', 'NA'];
const DAY_MS = 24 * 60 * 60 * 1000;

export async function movePlayer(viewer: Viewer, input: MoveInput, now: Date = new Date()) {
  const current = await prisma.player.findUnique({ where: { id: input.playerId } });
  if (!current) throw notFound('Player not found.');
  const name = `${current.firstName} ${current.lastName}`;

  const next = {
    teamId: input.teamId !== undefined ? input.teamId : current.teamId,
    level: input.level !== undefined ? input.level : current.level,
    status: input.status ?? current.status,
    mlbId: input.mlbId !== undefined ? input.mlbId : current.mlbId,
  };

  // 1. Who may.
  const refusal = playerChangeRefusal(viewer, current, next, (await loadLeagueState()).phase);
  if (refusal) throw forbidden(refusal);

  // 2. Linking stores the full profile fetched from MLB, never the browser's copy: the rules read
  // career stats from it, and a search result has none. It has to look like this player.
  const linking = next.mlbId !== null && next.mlbId !== current.mlbId;
  const profile = linking ? await fetchMlbProfile(next.mlbId!) : null;
  const mismatch = profile && !isCommish(viewer) ? linkMismatch(current, profile) : null;
  if (mismatch) throw badRequest(`${mismatch} If it really is him, ask the commissioner to link it.`);
  const facts = { ...current, mlbId: next.mlbId, birthdate: profile?.birthDate ? new Date(profile.birthDate) : current.birthdate, mlbRawData: profile ?? current.mlbRawData };

  // 3. On the 60-day IL until his date, a player can only be dropped.
  if (current.status === 'IL_60' && current.il60UnlockDate && now < current.il60UnlockDate && next.teamId !== null) {
    throw badRequest(`This player is locked on the 60-day IL until ${current.il60UnlockDate.toLocaleDateString()}.`);
  }
  let il60UnlockDate = current.il60UnlockDate;
  let backdatedTo: Date | null = null;
  if (next.status === 'IL_60' && current.status !== 'IL_60') {
    // Noon, so the date doesn't shift a day across time zones.
    backdatedTo = input.retroactiveDate ? new Date(`${input.retroactiveDate}T12:00:00`) : null;
    il60UnlockDate = new Date((backdatedTo ?? now).getTime() + 60 * DAY_MS);
  } else if (next.teamId === null || next.status !== 'IL_60') {
    il60UnlockDate = null; // dropped or activated
  }
  const comingOffList = next.status === 'ACTIVE' && ON_A_LIST.includes(current.status);
  if (next.teamId && comingOffList && !next.level) throw badRequest('Choose a level to activate this player to.');

  // 4. Minor league eligibility, for the player moving. Coming back from a list counts as a
  // transaction, so a grandfathered player is re-checked at his level (decided 2026-12-18).
  if (next.teamId && isMinorLevel(next.level)) {
    const moving = next.teamId !== current.teamId || next.level !== current.level;
    if (moving || comingOffList) {
      const check = checkLevelEligibility(eligibilityFactsFromPlayer(facts), next.level, now);
      if (!check.ok) throw forbidden(`Move Blocked: ${check.reason}`);
    }
  }

  // Moving a player between teams is the trade engine's job, which writes its own history.
  const move = classifyMove(current, next);
  const type: TransType | null = move === 'TRADE' ? null : move;
  const details = type ? describe(type, current.level, next.level, input.retroactiveDate) : '';
  const changesSpot = next.teamId !== current.teamId || next.level !== current.level || next.status !== current.status;

  try {
    // 5. In line with trade actions, so a trade can't promise or move him in between.
    return await tradeTransaction(now, async (tx) => {
      const fresh = await tx.player.findUniqueOrThrow({ where: { id: current.id } });
      if (fresh.teamId !== current.teamId || fresh.level !== current.level || fresh.status !== current.status) {
        throw conflict(`${name} was just changed. Reload the page and try again.`);
      }
      // A player promised in a pending trade can't be dropped or moved until it's settled
      // (PLAN T7). Linking his MLB profile is fine: it doesn't change his roster spot.
      if (current.teamId && changesSpot) {
        await assertNotCommitted(tx, { actingTeamId: current.teamId, playerIds: [current.id], pickIds: [], now });
      }
      if (next.teamId && changesSpot) await assertRoom(tx, next.teamId, current, next);

      const updated = await tx.player.update({
        where: { id: current.id },
        data: {
          teamId: next.teamId,
          level: next.level,
          status: next.status,
          mlbId: next.mlbId,
          // A new link passed the name check, or the commissioner chose it: he takes MLB's name (owner, 2026-12-30).
          ...(profile ? { mlbRawData: profile, birthdate: facts.birthdate, ...mlbName(profile) } : {}),
          il60UnlockDate,
        },
        include: { team: true },
      });
      if (profile) {
        await logTransaction(tx, {
          type: 'LINK_MLB',
          playerId: current.id,
          teamId: current.teamId,
          actorUserId: viewer.id,
          details: ['Linked to MLB profile', profile.fullName, `(#${profile.id})`].filter(Boolean).join(' '),
        });
      }
      if (type) {
        await logTransaction(tx, {
          type,
          playerId: current.id,
          teamId: next.teamId ?? current.teamId,
          actorUserId: viewer.id,
          from: { teamId: current.teamId, level: current.level, status: current.status },
          to: { teamId: next.teamId, level: next.level, status: next.status },
          effectiveAt: backdatedTo,
          details,
        });
      }
      return updated;
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw conflict('This MLB ID is already linked to another player.');
    }
    throw error;
  }
}

/**
 * The list or level the player is joining must have room once he's on it, when limits are
 * enforced. Only that one is checked: moving a player off a level that's already over is
 * always allowed, since it helps.
 */
async function assertRoom(
  tx: Prisma.TransactionClient,
  teamId: string,
  current: { id: string; teamId: string | null; level: Level | null; status: Status },
  next: { level: Level | null; status: Status },
) {
  const settings = await tx.leagueSettings.findUnique({ where: { id: 1 } });
  if (!settings?.enforceRosterLimits) return;
  const pool = (spot: { level: Level | null; status: Status }): keyof RosterCounts | null =>
    spot.status === 'ACTIVE' ? spot.level : ON_A_LIST.includes(spot.status) ? (spot.status as keyof RosterCounts) : null;
  const joining = pool(next);
  if (!joining || (current.teamId === teamId && pool(current) === joining)) return;

  const others = await tx.player.findMany({ where: { teamId, id: { not: current.id } }, select: { level: true, status: true } });
  const count = countRoster([...others, next])[joining];
  const limits: Record<keyof RosterCounts, number | null> = {
    MLB: settings.mlbLimit,
    AAA: settings.aaaLimit,
    AA: settings.aaLimit,
    A: settings.aLimit,
    IL: settings.ilLimit,
    IL_60: settings.il60Limit,
    NA: settings.naLimit,
  };
  const limit = limits[joining];
  if (limit === null || count <= limit) return;
  throw badRequest(next.status === 'ACTIVE' ? `The ${joining} active roster is full (Limit: ${limit}).` : `Your ${joining.replace('_', '-')} slots are full (Limit: ${limit}).`);
}

const describe = (type: TransType, from: Level | null, to: Level | null, retroactiveDate?: string): string => {
  const at = to && to !== from ? ` at ${to}` : '';
  const DETAILS: Partial<Record<TransType, string>> = {
    ADD: 'Added from Free Agency',
    DROP: 'Dropped to Free Agency',
    PROMOTE: `Moved from ${from} to ${to}`,
    DEMOTE: `Moved from ${from} to ${to}`,
    PLACE: `Placed at ${to}`,
    PLACE_ON_IL: 'Placed on Injured List',
    PLACE_ON_IL_60: `Placed on 60-Day IL${retroactiveDate ? ` (Retroactive to ${new Date(retroactiveDate).toLocaleDateString()})` : ''}`,
    PLACE_ON_NA: 'Placed on Not Active List',
    ACTIVATE_FROM_IL: `Activated to Roster${at}`,
    ACTIVATE_FROM_IL_60: `Activated to Roster${at}`,
    ACTIVATE_FROM_NA: `Activated to Roster${at}`,
    RETIRE: 'Marked as retired',
    UNRETIRE: `Returned from retirement${at}`,
  };
  return DETAILS[type] ?? '';
};
