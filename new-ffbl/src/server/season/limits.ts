// Turning roster limits on and off (step 5b.3). "Enforce roster limits" stays a commissioner
// switch; this is where it's flipped from the League status panel, logged on the League Wire, and
// where the teams it leaves over a limit are found. Counting and the limits are in
// server/roster/limits.ts.
import { prisma } from '@/lib/prisma';
import { isCommish, type Viewer } from '@/server/auth';
import { conflict, forbidden } from '@/server/http';
import { checkLimits, countRoster } from '@/server/roster/limits';
import { logTransaction } from '@/server/transactions/log';

type Db = Parameters<Parameters<typeof prisma.$transaction>[0]>[0] | typeof prisma;

export type OverLimitTeam = { teamId: string; teamName: string; problems: string[] };

/** Every team over a level or list limit, whether or not limits are enforced right now. */
export async function loadOverLimitTeams(db: Db = prisma): Promise<OverLimitTeam[]> {
  const settings = await db.leagueSettings.findUnique({ where: { id: 1 } });
  if (!settings) return [];
  const teams = await db.team.findMany({ select: { id: true, name: true, players: { select: { level: true, status: true } } }, orderBy: { name: 'asc' } });
  return teams.map((t) => ({ teamId: t.id, teamName: t.name, problems: checkLimits(countRoster(t.players), settings) })).filter((t) => t.problems.length > 0);
}

/** What a team is over, for the note on its own page. Empty while limits are off. */
export async function teamLimitProblems(teamId: string): Promise<string[]> {
  const settings = await prisma.leagueSettings.findUnique({ where: { id: 1 } });
  if (!settings?.enforceRosterLimits) return [];
  const players = await prisma.player.findMany({ where: { teamId }, select: { level: true, status: true } });
  return checkLimits(countRoster(players), settings);
}

/**
 * Commissioner only. Returns the teams over a limit when turning limits on (so the panel can offer
 * to email them), or nothing when turning them off.
 */
export async function setLimitsEnforced(viewer: Viewer, enforce: boolean): Promise<OverLimitTeam[]> {
  if (!isCommish(viewer)) throw forbidden('Only the commissioner can turn roster limits on or off.');
  return prisma.$transaction(async (tx) => {
    const settings = await tx.leagueSettings.findUnique({ where: { id: 1 }, select: { enforceRosterLimits: true } });
    if (settings && settings.enforceRosterLimits === enforce) throw conflict(`Roster limits are already ${enforce ? 'on' : 'off'}.`);
    await tx.leagueSettings.upsert({ where: { id: 1 }, update: { enforceRosterLimits: enforce }, create: { id: 1, enforceRosterLimits: enforce } });
    await logTransaction(tx, {
      type: 'SEASON',
      teamId: null,
      actorUserId: viewer.id,
      details: enforce ? 'Roster limits are now enforced.' : 'Roster limits are off.',
    });
    return enforce ? loadOverLimitTeams(tx) : [];
  });
}
