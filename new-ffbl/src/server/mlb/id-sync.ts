// The bulk MLB ID matcher (PLAN 6.4): MLB's season player lists, every level since 2015, in about
// 72 requests, in place of ~3,700 one-by-one name searches. Certain matches are linked with their
// full profile; the rest, and existing links that look wrong, become MlbLinkReview rows for the
// Commish Center. Run by the commissioner there, or by scripts/match-mlb-ids.ts at cutover.
//
// Bulk links write no LINK_MLB transaction: hundreds at cutover would bury the League Wire, and
// they are setup, not league moves. A link made by hand in the review list goes through
// movePlayer, which logs it.
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { fetchPeople, fetchSeasonPlayers, PROFILE_HYDRATE, type MlbPerson } from './client';
import { auditLinks, indexPeople, planMatches, type ListPerson, type Suggestion } from './id-match';
import { mlbName } from './names';

/** MLB, AAA, AA, High-A, Single-A and Rookie ball. The DSL id (5442) returns no season lists. */
export const MATCH_LEVELS = [1, 11, 12, 13, 14, 16];
/** Far enough back for every unlinked player in the legacy data (the oldest was born in 1985). */
export const FIRST_SEASON = 2015;
/** Profiles per request when storing a new link's MLB data, as in the player sync. */
const PROFILE_CHUNK = 300;

export type MatchResult = { checked: number; linked: number; toReview: number; mismatched: number; profilesMissed: number; seasons: string };
export type ReviewKind = 'UNLINKED' | 'MISMATCH' | 'KEPT';

const ymd = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

/** Every list, oldest season first, so a person's latest entry wins. A season's levels go in parallel. */
async function loadLists(firstSeason: number, lastSeason: number): Promise<ListPerson[]> {
  const people: ListPerson[] = [];
  for (let season = firstSeason; season <= lastSeason; season++) {
    const lists = await Promise.all(MATCH_LEVELS.map((sport) => fetchSeasonPlayers(sport, season)));
    for (const list of lists) people.push(...(list as ListPerson[]));
  }
  return people;
}

export async function matchMlbIds(opts: { now?: Date; firstSeason?: number } = {}): Promise<MatchResult> {
  const now = opts.now ?? new Date();
  const firstSeason = opts.firstSeason ?? FIRST_SEASON;
  const lastSeason = now.getUTCFullYear();
  // Fails the whole run if MLB can't be reached: nothing is written from half the lists.
  const index = indexPeople(await loadLists(firstSeason, lastSeason), firstSeason);

  const [unlinked, linked, kept] = await Promise.all([
    prisma.player.findMany({
      where: { mlbId: null },
      select: { id: true, firstName: true, lastName: true, birthdate: true, positions: { select: { abbrev: true } } },
    }),
    prisma.player.findMany({ where: { mlbId: { not: null } }, select: { id: true, firstName: true, lastName: true, birthdate: true, mlbId: true } }),
    prisma.mlbLinkReview.findMany({ where: { kind: 'KEPT' }, select: { playerId: true, mlbId: true } }),
  ]);

  const taken = new Map(linked.map((p) => [p.mlbId!, `${p.firstName} ${p.lastName}`]));
  const plan = planMatches(
    unlinked.map((p) => ({ id: p.id, firstName: p.firstName, lastName: p.lastName, birthdate: ymd(p.birthdate), positions: p.positions.map((x) => x.abbrev) })),
    index,
    taken,
  );
  // A link the commissioner already said to keep stays kept while it's the same link.
  const keptLink = new Set(kept.map((k) => `${k.playerId}:${k.mlbId}`));
  const mismatches = auditLinks(
    linked.map((p) => ({ ...p, mlbId: p.mlbId!, birthdate: ymd(p.birthdate) })),
    index,
  ).filter((m) => !keptLink.has(`${m.playerId}:${m.mlbId}`));

  // Each new link stores the full profile, as a hand link does: eligibility reads its career stats.
  let linkedCount = 0;
  let profilesMissed = 0;
  const lateReviews: typeof plan.reviews = [];
  for (let i = 0; i < plan.links.length; i += PROFILE_CHUNK) {
    const chunk = plan.links.slice(i, i + PROFILE_CHUNK);
    let profiles = new Map<number, MlbPerson>();
    try {
      profiles = new Map(
        (
          await fetchPeople(
            chunk.map((l) => l.mlbId),
            PROFILE_HYDRATE,
          )
        ).map((p) => [p.id, p]),
      );
    } catch (err) {
      // Linked anyway: the next Sync Players fills in the profile.
      console.error(`MLB ID match: profiles for ${chunk.length} new links failed:`, err);
    }
    for (const link of chunk) {
      const profile = profiles.get(link.mlbId);
      if (!profile) profilesMissed++;
      const birthDate = profile?.birthDate ?? link.birthDate;
      try {
        const { count } = await prisma.player.updateMany({
          where: { id: link.playerId, mlbId: null },
          data: {
            mlbId: link.mlbId,
            ...(birthDate ? { birthdate: new Date(birthDate.slice(0, 10)) } : {}),
            ...(profile ? { mlbRawData: profile as Prisma.InputJsonValue, ...mlbName(profile) } : {}),
          },
        });
        // 0: linked by hand since the run started.
        linkedCount += count;
      } catch (err) {
        // This id was linked to someone else since the run started.
        if (!(err instanceof Prisma.PrismaClientKnownRequestError) || err.code !== 'P2002') throw err;
        lateReviews.push({ playerId: link.playerId, note: `MLB #${link.mlbId} was linked to another player during the run.`, suggestions: [] });
      }
    }
  }

  const reviews = [...plan.reviews, ...lateReviews];
  await prisma.$transaction([
    prisma.mlbLinkReview.deleteMany({ where: { kind: { not: 'KEPT' } } }),
    prisma.mlbLinkReview.createMany({
      data: [
        ...reviews.map((r) => ({ playerId: r.playerId, kind: 'UNLINKED', note: r.note, suggestions: r.suggestions as unknown as Prisma.InputJsonValue })),
        ...mismatches.map((m) => ({
          playerId: m.playerId,
          kind: 'MISMATCH',
          mlbId: m.mlbId,
          note: m.note,
          suggestions: m.suggestions as unknown as Prisma.InputJsonValue,
        })),
      ],
      skipDuplicates: true,
    }),
  ]);

  return { checked: unlinked.length, linked: linkedCount, toReview: reviews.length, mismatched: mismatches.length, profilesMissed, seasons: `${firstSeason}–${lastSeason}` };
}

export type LinkReviewRow = {
  playerId: string;
  kind: 'UNLINKED' | 'MISMATCH';
  name: string;
  firstName: string;
  lastName: string;
  birthdate: string | null;
  positions: string[];
  team: string | null;
  level: string | null;
  mlbId: number | null;
  note: string;
  suggestions: Suggestion[];
  checkedAt: string | null;
};

/**
 * What still needs the commissioner, rostered players first: unlinked players (with the last run's
 * note when there was one) and links flagged as wrong that are still the same link.
 */
export async function loadLinkReview(): Promise<LinkReviewRow[]> {
  const [reviews, unlinked] = await Promise.all([
    prisma.mlbLinkReview.findMany({
      where: { kind: { not: 'KEPT' } },
      include: { player: { include: { team: { select: { name: true } }, positions: { select: { abbrev: true } } } } },
    }),
    prisma.player.findMany({
      where: { mlbId: null, status: { not: 'RETIRED' } },
      include: { team: { select: { name: true } }, positions: { select: { abbrev: true } } },
    }),
  ]);
  const byPlayer = new Map(reviews.map((r) => [r.playerId, r]));
  type P = (typeof unlinked)[number];
  const row = (p: P, kind: LinkReviewRow['kind'], r?: (typeof reviews)[number]): LinkReviewRow => ({
    playerId: p.id,
    kind,
    name: `${p.firstName} ${p.lastName}`,
    firstName: p.firstName,
    lastName: p.lastName,
    birthdate: ymd(p.birthdate),
    positions: p.positions.map((x) => x.abbrev),
    team: p.team?.name ?? null,
    level: p.level,
    mlbId: p.mlbId,
    note: r?.note ?? 'Not checked yet. Run Match MLB IDs.',
    suggestions: (r?.suggestions as Suggestion[] | undefined) ?? [],
    checkedAt: r?.createdAt.toISOString() ?? null,
  });

  const rows = [
    ...unlinked.map((p) => row(p, 'UNLINKED', byPlayer.get(p.id))),
    ...reviews.filter((r) => r.kind === 'MISMATCH' && r.player.mlbId === r.mlbId).map((r) => row(r.player, 'MISMATCH', r)),
  ];
  rows.sort((a, b) => Number(b.team !== null) - Number(a.team !== null) || (a.team ?? '').localeCompare(b.team ?? '') || a.lastName.localeCompare(b.lastName));
  return rows;
}

/**
 * "Keep link": the commissioner checked a flagged link and it's right, so he takes MLB's name (Enoli
 * Paredes, stored with his names swapped). Later runs leave it alone.
 */
export async function keepLink(playerId: string): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const updated = await tx.mlbLinkReview.updateMany({ where: { playerId, kind: 'MISMATCH' }, data: { kind: 'KEPT' } });
    if (!updated.count) return false;
    const player = await tx.player.findUniqueOrThrow({ where: { id: playerId }, select: { mlbRawData: true } });
    const names = player.mlbRawData ? mlbName(player.mlbRawData as MlbPerson) : null;
    if (names) await tx.player.update({ where: { id: playerId }, data: names });
    return true;
  });
}
