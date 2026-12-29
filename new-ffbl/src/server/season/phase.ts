// Moving the league through its year (step 5b.3). Only the commissioner moves the phase, with a
// button, after checking what the panel shows him; nothing here runs on a date. Each move goes on
// the League Wire as a SEASON entry. The rules for each phase are in state.ts.
import { prisma } from '@/lib/prisma';
import { isCommish, type Viewer } from '@/server/auth';
import { badRequest, conflict, forbidden } from '@/server/http';
import { logTransaction } from '@/server/transactions/log';
import { clockState } from '@/server/draft/clock';
import { complianceReport, type ComplianceRow } from './compliance';
import { loadOverLimitTeams, type OverLimitTeam } from './limits';
import { ensureSeason } from './load';
import { generatePicks, pickYears } from './picks';

type Db = Parameters<Parameters<typeof prisma.$transaction>[0]>[0] | typeof prisma;

export type ComplianceReport = { cap: number; rows: ComplianceRow[] };

/** Every team against the offseason roster cap, furthest over first. */
export async function loadComplianceReport(db: Db = prisma): Promise<ComplianceReport> {
  const settings = await db.leagueSettings.findUnique({ where: { id: 1 }, select: { offseasonRosterCap: true } });
  const cap = settings?.offseasonRosterCap ?? 40;
  const teams = await db.team.findMany({
    select: {
      id: true,
      name: true,
      players: { select: { id: true, firstName: true, lastName: true, status: true } },
      hallOfFame: { select: { playerId: true } },
    },
  });
  const rows = complianceReport(
    teams.map((t) => ({
      id: t.id,
      name: t.name,
      players: t.players.map((p) => ({ id: p.id, name: `${p.firstName} ${p.lastName}`, status: p.status })),
      hallOfFameIds: t.hallOfFame.map((h) => h.playerId),
    })),
    cap,
  );
  return { cap, rows };
}

/**
 * Commissioner only: the compliance date. Closes free-agent adds for managers until the season
 * starts (state.ts addsClosed). Returns the roster check as it stood at that moment.
 */
export async function startCompliance(viewer: Viewer, now: Date = new Date()): Promise<ComplianceReport> {
  if (!isCommish(viewer)) throw forbidden('Only the commissioner can start compliance.');
  return prisma.$transaction(async (tx) => {
    const settings = await tx.leagueSettings.findUnique({ where: { id: 1 }, include: { activeSeasonRow: true } });
    const season = settings?.activeSeasonRow;
    if (!season) throw badRequest('Choose the active season in League Settings first.');
    if (season.phase !== 'OFFSEASON') throw conflict(`Compliance has already started for ${season.year}.`);

    await tx.season.update({ where: { year: season.year }, data: { phase: 'POST_COMPLIANCE', complianceDate: now } });
    await logTransaction(tx, {
      type: 'SEASON',
      teamId: null,
      actorUserId: viewer.id,
      details: `${season.year} compliance started. Adds are closed until the season starts; drops, trades, and level moves still work.`,
    });
    return loadComplianceReport(tx);
  });
}

/**
 * Flip the limits switch inside a phase move. Returns the sentence to add to the move's one League
 * Wire entry (they happen together, so they're told together), or '' if nothing changed.
 */
async function switchLimits(tx: Db, enforce: boolean): Promise<string> {
  const settings = await tx.leagueSettings.findUnique({ where: { id: 1 }, select: { enforceRosterLimits: true } });
  if (settings?.enforceRosterLimits === enforce) return '';
  await tx.leagueSettings.update({ where: { id: 1 }, data: { enforceRosterLimits: enforce } });
  return enforce ? ' Roster limits are now enforced.' : ' Roster limits are off.';
}

async function activeSeasonRow(tx: Db) {
  const settings = await tx.leagueSettings.findUnique({ where: { id: 1 }, include: { activeSeasonRow: true } });
  if (!settings?.activeSeasonRow) throw badRequest('Choose the active season in League Settings first.');
  return { settings, season: settings.activeSeasonRow };
}

export type StartSeasonChecklist = {
  draft: { kind: 'complete' } | { kind: 'unordered' } | { kind: 'open'; picksLeft: number };
  awaitingPlacement: { teamName: string; count: number }[];
  /** Teams over a limit, whether or not limits are on yet. */
  overLimit: OverLimitTeam[];
};

/** What the commissioner checks before Start season. Warnings only: he decides. */
export async function startSeasonChecklist(db: Db = prisma): Promise<StartSeasonChecklist> {
  const settings = await db.leagueSettings.findUnique({ where: { id: 1 }, select: { activeSeason: true } });
  const picks = settings?.activeSeason
    ? await db.draftPick.findMany({ where: { year: settings.activeSeason }, select: { id: true, pickNumber: true, playerId: true, forfeitedAt: true } })
    : [];
  const clock = clockState(picks);
  const draft: StartSeasonChecklist['draft'] = clock.kind === 'on' ? { kind: 'open', picksLeft: picks.filter((p) => !p.playerId && !p.forfeitedAt).length } : clock;
  const unplaced = await db.player.groupBy({ by: ['teamId'], where: { teamId: { not: null }, level: null, status: 'ACTIVE' }, _count: { _all: true } });
  const names = new Map((await db.team.findMany({ where: { id: { in: unplaced.map((u) => u.teamId as string) } }, select: { id: true, name: true } })).map((t) => [t.id, t.name]));
  const awaitingPlacement = unplaced
    .map((u) => ({ teamName: names.get(u.teamId as string) ?? 'Unknown team', count: u._count._all }))
    .sort((x, y) => x.teamName.localeCompare(y.teamName));
  return { draft, awaitingPlacement, overLimit: await loadOverLimitTeams(db) };
}

/**
 * Commissioner only: after the draft. Moves to the regular season, closes the draft, and (if he
 * chooses, the usual case) turns roster limits on. Returns the teams over a limit if it did.
 */
export async function startSeason(viewer: Viewer, input: { turnLimitsOn: boolean }, now: Date = new Date()): Promise<OverLimitTeam[]> {
  if (!isCommish(viewer)) throw forbidden('Only the commissioner can start the season.');
  return prisma.$transaction(async (tx) => {
    const { season } = await activeSeasonRow(tx);
    if (season.phase === 'OFFSEASON') throw conflict('Start compliance first.');
    if (season.phase !== 'POST_COMPLIANCE') throw conflict(`The ${season.year} season has already started.`);

    await tx.season.update({ where: { year: season.year }, data: { phase: 'REGULAR_SEASON', startedAt: now } });
    await tx.leagueSettings.update({ where: { id: 1 }, data: { isDraftOpen: false } });
    const limits = input.turnLimitsOn ? await switchLimits(tx, true) : '';
    await logTransaction(tx, { type: 'SEASON', teamId: null, actorUserId: viewer.id, details: `The ${season.year} season has started.${limits}` });
    return input.turnLimitsOn ? loadOverLimitTeams(tx) : [];
  });
}

export type EndSeasonChecklist = { year: number; nextYear: number; champion: string | null; standingsEntered: number; teams: number; pickYears: number[] };

/** What the commissioner checks before End season. Warnings only. */
export async function endSeasonChecklist(db: Db = prisma): Promise<EndSeasonChecklist> {
  const { settings, season } = await activeSeasonRow(db);
  const champion = season.ffblChampion.trim();
  return {
    year: season.year,
    nextYear: season.year + 1,
    champion: champion && champion !== 'TBD' ? champion : null,
    standingsEntered: await db.seasonStanding.count({ where: { year: season.year, finalRank: { not: null } } }),
    teams: await db.team.count(),
    pickYears: pickYears(season.year + 1, settings.futureDraftYears),
  };
}

/**
 * Commissioner only: after the playoffs. Records when the season ended, makes next year the active
 * season in its offseason, creates the draft picks teams should be able to trade, and (if he
 * chooses) turns roster limits off for the offseason.
 */
export async function endSeason(viewer: Viewer, input: { turnLimitsOff: boolean }, now: Date = new Date()): Promise<void> {
  if (!isCommish(viewer)) throw forbidden('Only the commissioner can end the season.');
  await prisma.$transaction(async (tx) => {
    const { settings, season } = await activeSeasonRow(tx);
    if (season.phase !== 'REGULAR_SEASON') throw conflict('Start the season first.');
    const next = season.year + 1;

    await tx.season.update({ where: { year: season.year }, data: { endedAt: now } });
    await ensureSeason(tx, next);
    await tx.leagueSettings.update({ where: { id: 1 }, data: { activeSeason: next } });
    for (const year of pickYears(next, settings.futureDraftYears)) await generatePicks(tx, year);
    const limits = input.turnLimitsOff ? await switchLimits(tx, false) : '';
    await logTransaction(tx, { type: 'SEASON', teamId: null, actorUserId: viewer.id, details: `The ${season.year} season has ended, and the offseason has started.${limits}` });
  });
}
