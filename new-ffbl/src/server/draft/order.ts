// The draft order (PLAN RH15). The commissioner drags teams into order after the lottery; saving
// numbers every pick of the draft. It starts from last season's standings reversed (final ranks
// once every team has one, else season ranks: PLAN RH11), but once saved
// the saved order is what loads, so a manual change (a penalty, a coin-flip tiebreak) survives.
// It locks once the draft opens or any pick is used: renumbering mid-draft would move the clock.
import { prisma } from '@/lib/prisma';
import { isCommish, type Viewer } from '@/server/auth';
import { badRequest, conflict, forbidden } from '@/server/http';
import { loadLeagueState } from '@/server/season/load';
import { draftSlots, type DraftSlots } from '@/lib/picks';
import { draftRanks } from '@/server/season/standings';

type Db = Parameters<Parameters<typeof prisma.$transaction>[0]>[0] | typeof prisma;

export type DraftOrderTeam = { teamId: string; teamName: string; rank: number | null };
export type DraftOrder = { year: number; standingsYear: number; rankSource: 'final' | 'regularSeason'; saved: boolean; locked: boolean; teams: DraftOrderTeam[] };

async function lockedReason(db: Db, year: number, draftYear: number, draftOpen: boolean) {
  const used = await db.draftPick.count({ where: { year, playerId: { not: null } } });
  return (year === draftYear && draftOpen) || used > 0;
}

/** The active draft's order: saved, or reversed standings until it is. */
export async function loadDraftOrder(db: Db = prisma): Promise<DraftOrder> {
  const league = await loadLeagueState(db);
  const year = league.draftYear;
  const [teams, standings, picks] = await Promise.all([
    db.team.findMany({ select: { id: true, name: true }, orderBy: { name: 'asc' } }),
    db.seasonStanding.findMany({ where: { year: league.standingsYear }, select: { teamId: true, regularSeasonRank: true, finalRank: true } }),
    db.draftPick.findMany({ where: { year }, select: { round: true, pickNumber: true, originalOwnerId: true } }),
  ]);
  const { source: rankSource, rank } = draftRanks(standings);
  const saved = picks.length > 0 && picks.every((p) => p.pickNumber !== null);

  // A saved slot is the pick number within its round.
  const slot = new Map<string, number>();
  if (saved) for (const p of picks) slot.set(p.originalOwnerId, p.pickNumber! - (p.round - 1) * teams.length);

  const position = (id: string) => (saved ? (slot.get(id) ?? Infinity) : -(rank.get(id) ?? -Infinity));
  const ordered = [...teams].sort((x, y) => position(x.id) - position(y.id) || x.name.localeCompare(y.name));
  return {
    year,
    standingsYear: league.standingsYear,
    rankSource,
    saved,
    locked: await lockedReason(db, year, league.draftYear, league.draftOpen),
    teams: ordered.map((t) => ({ teamId: t.id, teamName: t.name, rank: rank.get(t.id) ?? null })),
  };
}

/**
 * Each team's estimated slot in the next draft, for showing "est. pick #7" before the order is
 * saved (5d). Saved picks carry their own number, so this only fills the gap before saving.
 */
export async function loadDraftSlots(db: Db = prisma): Promise<DraftSlots | null> {
  const league = await loadLeagueState(db);
  const [teams, standings] = await Promise.all([
    db.team.findMany({ select: { id: true, name: true } }),
    db.seasonStanding.findMany({ where: { year: league.standingsYear }, select: { teamId: true, regularSeasonRank: true, finalRank: true } }),
  ]);
  return draftSlots(league.draftYear, teams, draftRanks(standings).rank);
}

/**
 * Commissioner only. The order is linear: the original team's slot sets the pick number in every
 * round, whoever owns the pick now, so with 16 teams 3rd overall picks 3, 19, 35, ... (PLAN DB4).
 */
export async function saveDraftOrder(viewer: Viewer, input: { year: number; orderedTeamIds: string[] }) {
  if (!isCommish(viewer)) throw forbidden('Only the commissioner can set the draft order.');
  const { year, orderedTeamIds } = input;
  await prisma.$transaction(async (tx) => {
    const league = await loadLeagueState(tx);
    if (await lockedReason(tx, year, league.draftYear, league.draftOpen)) throw conflict(`The ${year} draft has started, so its order is locked.`);

    // Every team exactly once, or pick numbers collide (PLAN API8).
    const teamIds = new Set((await tx.team.findMany({ select: { id: true } })).map((t) => t.id));
    const submitted = new Set(orderedTeamIds);
    if (submitted.size !== orderedTeamIds.length || submitted.size !== teamIds.size || !orderedTeamIds.every((id) => teamIds.has(id))) {
      throw badRequest(`The draft order must list all ${teamIds.size} teams exactly once.`);
    }

    const slot = new Map(orderedTeamIds.map((id, i) => [id, i + 1]));
    const picks = await tx.draftPick.findMany({ where: { year }, select: { id: true, round: true, originalOwnerId: true } });
    for (const pick of picks) {
      await tx.draftPick.update({ where: { id: pick.id }, data: { pickNumber: (pick.round - 1) * orderedTeamIds.length + slot.get(pick.originalOwnerId)! } });
    }
  });
}
