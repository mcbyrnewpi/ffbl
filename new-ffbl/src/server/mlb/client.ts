// The one way the app calls the MLB Stats API (PLAN 6.3). One base URL, a timeout on every call,
// and one error when MLB can't be reached, so callers decide what that means for them.

const BASE = 'https://statsapi.mlb.com/api/v1';
const TIMEOUT_MS = 10_000;

/** MLB, every affiliated minor level, and the Dominican Summer League: where FFBL players play. */
export const ALL_LEVELS = '1,11,12,13,14,16,5442';
/** Everything the eligibility rules and player cards read, stored as Player.mlbRawData. */
export const PROFILE_HYDRATE = 'currentTeam,stats(group=[hitting,pitching,fielding],type=[yearByYear,season,career,projected]),transactions';
/** IDs per people request, short enough for the URL. */
export const PEOPLE_CHUNK = 100;

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the Stats API's shape, stored as it comes
export type MlbPerson = { id: number; birthDate?: string } & Record<string, any>;

export class MlbUnavailable extends Error {
  constructor(cause: unknown) {
    super(`MLB Stats API unavailable: ${cause instanceof Error ? cause.message : String(cause)}`);
    this.name = 'MlbUnavailable';
  }
}

/** GET a Stats API path. Null for a 404; MlbUnavailable for anything else that isn't a success. */
export async function mlbGet<T>(path: string): Promise<T | null> {
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch (err) {
    throw new MlbUnavailable(err);
  }
  if (res.status === 404) return null;
  if (!res.ok) throw new MlbUnavailable(`status ${res.status}`);
  try {
    return (await res.json()) as T;
  } catch (err) {
    throw new MlbUnavailable(err);
  }
}

/** People by id, in one request (at most PEOPLE_CHUNK ids). Unknown ids are simply missing. */
export async function fetchPeople(ids: number[], hydrate: string = PROFILE_HYDRATE): Promise<MlbPerson[]> {
  if (ids.length === 0) return [];
  const data = await mlbGet<{ people?: MlbPerson[] }>(`/people?personIds=${ids.join(',')}&hydrate=${hydrate}`);
  return data?.people ?? [];
}

/** Minor-league season lines by level (and a "Minors" total per season), for the AI's trade facts. */
export const MINORS_HYDRATE = 'stats(group=[hitting,pitching],type=[yearByYear],leagueListId=milb_all)';

/**
 * MLB's name search across every level. MLB matches periods literally: "D.J. Peters" finds only
 * D.J. Peterson, while MLB spells him "DJ Peters". So a name with periods is searched both ways.
 */
export async function searchPeople(name: string, hydrate = 'currentTeam,primaryPosition,transactions'): Promise<MlbPerson[]> {
  const search = async (n: string) =>
    (await mlbGet<{ people?: MlbPerson[] }>(`/people/search?names=${encodeURIComponent(n)}&sportIds=${ALL_LEVELS}&hydrate=${hydrate}`))?.people ?? [];
  const bare = name.replace(/\./g, '').replace(/\s+/g, ' ').trim();
  const lists = await Promise.all(bare && bare !== name.trim() ? [search(name), search(bare)] : [search(name)]);
  const seen = new Set<number>();
  return lists.flat().filter((p) => !seen.has(p.id) && seen.add(p.id));
}

/** Only what ID matching reads: about a fifth of the full list's size. */
const LIST_FIELDS = 'people,id,fullName,firstName,useName,middleName,lastName,useLastName,birthDate,primaryPosition,abbreviation';

/** Everyone who played at one level (a sport id) in one season. */
export async function fetchSeasonPlayers(sportId: number, season: number): Promise<MlbPerson[]> {
  const data = await mlbGet<{ people?: MlbPerson[] }>(`/sports/${sportId}/players?season=${season}&fields=${LIST_FIELDS}`);
  return data?.people ?? [];
}
