// One player's full profile from the MLB Stats API, in the shape stored as Player.mlbRawData.
// The eligibility rules read career stats from it and count missing stats as zero, so a
// partial profile (such as a search result) would pass a veteran as a prospect.
import { HttpError, notFound } from '@/server/http';
import { fetchPeople, type MlbPerson } from './client';

export type MlbProfile = MlbPerson;

/** Throws an HttpError when MLB can't be reached or has no such player. Never returns a partial profile. */
export async function fetchMlbProfile(mlbId: number): Promise<MlbProfile> {
  let people: MlbProfile[];
  try {
    people = await fetchPeople([mlbId]);
  } catch (error) {
    console.error('MLB profile fetch failed:', error);
    throw new HttpError(502, 'MLB_UNAVAILABLE', "Couldn't reach MLB for this player's profile. Nothing was saved; try again in a minute.");
  }
  const person = people.find((p) => p.id === mlbId);
  if (!person) throw notFound('There is no MLB profile with that id.');
  return person;
}
