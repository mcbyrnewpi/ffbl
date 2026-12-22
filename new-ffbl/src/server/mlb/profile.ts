// One player's full profile from the MLB Stats API, in the shape stored as Player.mlbRawData.
// The eligibility rules read career stats from it and count missing stats as zero, so a
// partial profile (such as a search result) would pass a veteran as a prospect.
import { HttpError, notFound } from '@/server/http';

const HYDRATE = 'currentTeam,stats(group=[hitting,pitching,fielding],type=[yearByYear,season,career,projected]),transactions';
const TIMEOUT_MS = 10_000;

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the Stats API's shape, stored as it comes
export type MlbProfile = { id: number; birthDate?: string } & Record<string, any>;

/** Throws an HttpError when MLB can't be reached or has no such player. Never returns a partial profile. */
export async function fetchMlbProfile(mlbId: number): Promise<MlbProfile> {
  let people: MlbProfile[];
  try {
    const res = await fetch(`https://statsapi.mlb.com/api/v1/people?personIds=${mlbId}&hydrate=${HYDRATE}`, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    // MLB answers 404 for an unknown id.
    if (!res.ok && res.status !== 404) throw new Error(`MLB Stats API responded with ${res.status}`);
    people = res.ok ? ((await res.json()).people ?? []) : [];
  } catch (error) {
    console.error('MLB profile fetch failed:', error);
    throw new HttpError(502, 'MLB_UNAVAILABLE', "Couldn't reach MLB for this player's profile. Nothing was saved; try again in a minute.");
  }
  const person = people.find((p) => p.id === mlbId);
  if (!person) throw notFound('There is no MLB profile with that id.');
  return person;
}
