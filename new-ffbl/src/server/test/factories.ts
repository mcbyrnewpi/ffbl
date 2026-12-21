// Small builders for DB-backed tests. Each fills the required fields with unique,
// readable defaults; pass overrides for whatever the test is about.
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';

let seq = 0;
const next = () => ++seq;

export function makeTeam(data: Partial<Prisma.TeamUncheckedCreateInput> = {}) {
  const n = next();
  return prisma.team.create({ data: { name: `Team ${n}`, ...data } });
}

export function makeUser(data: Partial<Prisma.UserUncheckedCreateInput> = {}) {
  const n = next();
  // .test is a reserved TLD, so these can never reach a real inbox.
  return prisma.user.create({ data: { name: `Manager ${n}`, email: `manager${n}@example.test`, ...data } });
}

/** A manager of `teamId`; primary unless told otherwise. */
export function makeManager(teamId: string, data: Partial<Prisma.UserUncheckedCreateInput> = {}) {
  return makeUser({ teamId, isPrimaryManager: true, ...data });
}

export function makePlayer(data: Partial<Prisma.PlayerUncheckedCreateInput> = {}) {
  const n = next();
  return prisma.player.create({
    data: { firstName: 'Player', lastName: `${n}`, level: 'MLB', status: 'ACTIVE', ...data },
  });
}

/** A linked 20-year-old with no MLB experience: eligible at every minor league level. */
export function makeProspect(data: Partial<Prisma.PlayerUncheckedCreateInput> = {}) {
  return makePlayer({
    mlbId: 900_000 + next(),
    birthdate: new Date(Date.UTC(new Date().getUTCFullYear() - 20, 0, 1)),
    mlbRawData: { currentTeam: { id: 147, name: 'New York Yankees' } },
    ...data,
  });
}

/** The season row for `year` (picks reference it). Award fields are required, so fill placeholders. */
export function makeSeason(year: number, data: Partial<Prisma.SeasonUncheckedCreateInput> = {}) {
  const tbd = { ffblChampion: 'TBD', playoffMvp: 'TBD', regularSeasonBest: 'TBD', mlbMvp: 'TBD', mlbCyYoung: 'TBD', mlbRoy: 'TBD' };
  return prisma.season.upsert({ where: { year }, create: { year, ...tbd, ...data }, update: data });
}

/** A pick owned (originally and currently) by `ownerId`; creates its season if needed. */
export async function makePick(ownerId: string, data: Partial<Prisma.DraftPickUncheckedCreateInput> = {}) {
  const year = data.year ?? 2027;
  await makeSeason(year);
  return prisma.draftPick.create({
    data: { round: 1, originalOwnerId: ownerId, currentOwnerId: ownerId, ...data, year },
  });
}

/** The single settings row, with schema defaults unless overridden. */
export function makeLeagueSettings(data: Partial<Prisma.LeagueSettingsUncheckedCreateInput> = {}) {
  return prisma.leagueSettings.upsert({ where: { id: 1 }, create: { id: 1, ...data }, update: data });
}
