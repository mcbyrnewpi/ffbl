// Moving the league through its year (step 5b.3). Only the commissioner moves the phase, with a
// button, after checking what the panel shows him; nothing here runs on a date. Each move goes on
// the League Wire as a SEASON entry. The rules for each phase are in state.ts.
import { prisma } from '@/lib/prisma';
import { isCommish, type Viewer } from '@/server/auth';
import { badRequest, conflict, forbidden } from '@/server/http';
import { logTransaction } from '@/server/transactions/log';
import { complianceReport, type ComplianceRow } from './compliance';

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

export type OverCapNotice = { teamId: string; teamName: string; count: number; cap: number; emails: string[] };

/** Every manager (primary and co-managers) of each team over the cap, for the optional email. */
export async function overCapRecipients(): Promise<OverCapNotice[]> {
  const { cap, rows } = await loadComplianceReport();
  const over = rows.filter((r) => r.over > 0);
  const managers = await prisma.user.findMany({
    where: { teamId: { in: over.map((r) => r.teamId) }, email: { not: null } },
    select: { teamId: true, email: true },
  });
  return over.map((r) => ({
    teamId: r.teamId,
    teamName: r.teamName,
    count: r.count,
    cap,
    emails: managers.filter((m) => m.teamId === r.teamId).map((m) => m.email as string),
  }));
}
