// Reading and saving a season's divisions (rules in divisions.ts).
import { prisma } from '@/lib/prisma';
import { isCommish, type Viewer } from '@/server/auth';
import { badRequest, forbidden } from '@/server/http';
import { applyDivisionEdits, divisionNames, teamDivision, type DivisionEdit } from './divisions';
import { ensureSeason } from './load';

type Db = Parameters<Parameters<typeof prisma.$transaction>[0]>[0] | typeof prisma;

export type SeasonDivisions = { year: number; names: string[]; byTeam: Record<string, string | null> };

async function seasonNames(db: Db, year: number, previous: string[]) {
  const [season, rows] = await Promise.all([
    db.season.findUnique({ where: { year }, select: { divisions: true } }),
    db.seasonStanding.findMany({ where: { year }, select: { teamId: true, division: true } }),
  ]);
  return { names: divisionNames({ saved: season?.divisions ?? [], standings: rows.map((r) => r.division), previous }), rows };
}

/** The season's names, and where each team starts in them. */
export async function loadDivisions(year: number, db: Db = prisma): Promise<SeasonDivisions> {
  const last = await seasonNames(db, year - 1, []);
  const { names, rows } = await seasonNames(db, year, last.names);
  const current = new Map(rows.map((r) => [r.teamId, r.division]));
  const previous = new Map(last.rows.map((r) => [r.teamId, r.division]));
  const teams = await db.team.findMany({ select: { id: true }, orderBy: { name: 'asc' } });
  return {
    year,
    names,
    byTeam: Object.fromEntries(teams.map((t) => [t.id, teamDivision({ current: current.get(t.id) ?? null, previous: previous.get(t.id) ?? null, names })])),
  };
}

/** Commissioner only. Renaming a division moves its teams' standings rows along with it. */
export async function saveDivisions(viewer: Viewer, input: { year: number; edits: DivisionEdit[] }) {
  if (!isCommish(viewer)) throw forbidden('Only the commissioner can edit divisions.');
  await prisma.$transaction(async (tx) => {
    await ensureSeason(tx, input.year);
    const { names: current } = await loadDivisions(input.year, tx);
    const rows = await tx.seasonStanding.findMany({ where: { year: input.year }, select: { id: true, division: true } });
    const result = applyDivisionEdits(current, input.edits, new Set(rows.map((r) => r.division).filter((d): d is string => Boolean(d))));
    if (!result.ok) throw badRequest(result.problem);
    const renamed = new Map(result.renames.map((r) => [r.from, r.to]));
    for (const r of rows) if (r.division && renamed.has(r.division)) await tx.seasonStanding.update({ where: { id: r.id }, data: { division: renamed.get(r.division) } });
    await tx.season.update({ where: { year: input.year }, data: { divisions: result.names } });
  });
}
