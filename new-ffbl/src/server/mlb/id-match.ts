// Matches FFBL players to MLB ids from MLB's season player lists (PLAN 6.4), in place of one name
// search per player. Birthdate and surname together are close to unique, so they link a player on
// their own; a unique name links one with no birthdate on record. Anything less certain is a
// suggestion for the commissioner to confirm (owner, 2026-12-30): a wrong link decides minor league
// eligibility. Pure: id-sync.ts fetches the lists and writes the results.

import { linkMismatch } from './link-check';
import { firstKey, sameSurname, sharesInitial, surnameWords } from './names';

/** One person in a `/sports/{id}/players?season=` list, trimmed to the fields matching reads. */
export type ListPerson = {
  id: number;
  fullName?: string;
  firstName?: string;
  useName?: string;
  middleName?: string;
  lastName?: string;
  useLastName?: string;
  birthDate?: string;
  primaryPosition?: { abbreviation?: string };
};

/** An FFBL player to match. `birthdate` is YYYY-MM-DD; `positions` are FFBL abbreviations. */
export type OurPlayer = { id: string; firstName: string; lastName: string; birthdate: string | null; positions: string[] };

export type Suggestion = { mlbId: number; fullName: string; birthDate: string | null; position: string | null; why: string };
export type Match = { kind: 'link'; mlbId: number; by: 'birthdate' | 'name' } | { kind: 'review'; note: string; suggestions: Suggestion[] };

/** `since`: the first season in the lists, for saying how far back they go. */
export type PeopleIndex = { byId: Map<number, ListPerson>; bySurname: Map<string, ListPerson[]>; byBirthdate: Map<string, ListPerson[]>; since: number };

const MAX_SUGGESTIONS = 5;

/** Index the lists. Pass the oldest season first: a later entry for the same person replaces it. */
export function indexPeople(people: Iterable<ListPerson>, since: number): PeopleIndex {
  const byId = new Map<number, ListPerson>();
  for (const p of people) byId.set(p.id, p);
  const bySurname = new Map<string, ListPerson[]>();
  for (const p of byId.values()) {
    const keys = new Set([...surnameWords(p.lastName), ...surnameWords(p.useLastName)]);
    for (const k of keys) bySurname.set(k, [...(bySurname.get(k) ?? []), p]);
  }
  const byBirthdate = new Map<string, ListPerson[]>();
  for (const p of byId.values()) {
    const day = p.birthDate?.slice(0, 10);
    if (day) byBirthdate.set(day, [...(byBirthdate.get(day) ?? []), p]);
  }
  return { byId, bySurname, byBirthdate, since };
}

const birthDay = (p: ListPerson) => p.birthDate?.slice(0, 10) ?? null;
const sameSurnameAs = (player: OurPlayer, p: ListPerson) => [p.lastName, p.useLastName].some((n) => sameSurname(surnameWords(player.lastName), surnameWords(n)));
const sameFirstName = (player: OurPlayer, p: ListPerson) => [p.firstName, p.useName].some((n) => n && firstKey(n) === firstKey(player.firstName));
// The same rule as the link check, so whatever links here also passes the audit below.
const sameInitial = (player: OurPlayer, p: ListPerson) => sharesInitial(player.firstName, [p.firstName, p.useName, p.middleName]);

const PITCHER = new Set(['SP', 'RP', 'P']);
/** Pitcher with pitcher, hitter with hitter. A two-way player, or one with no positions, fits either. */
const fitsPosition = (player: OurPlayer, p: ListPerson) => {
  const theirs = p.primaryPosition?.abbreviation;
  if (!player.positions.length || !theirs || theirs === 'TWP') return true;
  return player.positions.every((pos) => PITCHER.has(pos)) === (theirs === 'P');
};

/** Letters to add, drop or change to turn one word into the other. */
export function editDistance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

/** How two birthdates differ when one is probably a typo of the other, or null. */
export function nearBirthdate(ours: string, theirs: string): string | null {
  if (ours === theirs) return null;
  const days = Math.abs(Date.parse(ours) - Date.parse(theirs)) / 86_400_000;
  if (days === 1) return 'a day apart';
  const [y1, m1, d1] = ours.split('-');
  const [y2, m2, d2] = theirs.split('-');
  if (y1 !== y2) return null;
  const digitsOff = [...`${m1}${d1}`].filter((c, i) => c !== `${m2}${d2}`[i]).length;
  if (digitsOff === 1) return 'one digit off';
  if (m1 === d2 && d1 === m2) return 'day and month swapped';
  return null;
}

const suggest = (p: ListPerson, why: string): Suggestion => ({
  mlbId: p.id,
  fullName: p.fullName ?? `${p.useName ?? p.firstName ?? ''} ${p.lastName ?? ''}`.trim(),
  birthDate: birthDay(p),
  position: p.primaryPosition?.abbreviation ?? null,
  why,
});
const review = (note: string, suggestions: Suggestion[] = []): Match => ({ kind: 'review', note, suggestions: suggestions.slice(0, MAX_SUGGESTIONS) });

export function matchPlayer(player: OurPlayer, index: PeopleIndex): Match {
  const keys = surnameWords(player.lastName);
  const seen = new Set<number>();
  const sameSurnames = keys.flatMap((k) => index.bySurname.get(k) ?? []).filter((p) => !seen.has(p.id) && seen.add(p.id) && sameSurnameAs(player, p));

  if (player.birthdate) {
    const born = sameSurnames.filter((p) => birthDay(p) === player.birthdate);
    let fits = born.filter((p) => sameInitial(player, p));
    if (fits.length > 1) fits = fits.filter((p) => sameFirstName(player, p));
    if (fits.length === 1) return { kind: 'link', mlbId: fits[0].id, by: 'birthdate' };
    if (fits.length > 1)
      return review(
        `${fits.length} MLB players share this name and birthdate.`,
        fits.map((p) => suggest(p, 'same name and birthdate')),
      );
    // A nickname ("Buddy" for Michael): likely him, but the commissioner says so.
    if (born.length)
      return review(
        'Same surname and birthdate, different first name.',
        born.map((p) => suggest(p, 'different first name')),
      );

    const near = sameSurnames.flatMap((p) => {
      const why = sameInitial(player, p) && birthDay(p) ? nearBirthdate(player.birthdate!, birthDay(p)!) : null;
      return why ? [suggest(p, why)] : [];
    });
    // A misspelled surname (Schlitter for Schlittler): same birthdate and initial, a letter or two off.
    const ourSurname = surnameWords(player.lastName).join('');
    // Room for a slip scales with length: two letters in Schlittler, one in Garcia, none in Oh.
    const slack = ourSurname.length >= 8 ? 2 : ourSurname.length >= 4 ? 1 : 0;
    const respelled = (index.byBirthdate.get(player.birthdate) ?? []).flatMap((p) => {
      const theirs = surnameWords(p.lastName).join('');
      return sameInitial(player, p) && slack > 0 && editDistance(ourSurname, theirs) <= slack ? [suggest(p, `surname spelled ${p.lastName}`)] : [];
    });
    if (near.length || respelled.length) return review('No MLB player with this name and birthdate. Close match:', [...near, ...respelled]);

    const named = sameSurnames.filter((p) => sameFirstName(player, p));
    if (named.length)
      return review(
        'MLB players with this name have other birthdates.',
        named.map((p) => suggest(p, birthDay(p) ? 'other birthdate' : 'no birthdate')),
      );
    return review(`Not in MLB's player lists since ${index.since}.`);
  }

  let named = sameSurnames.filter((p) => sameFirstName(player, p));
  if (named.length > 1) named = named.filter((p) => fitsPosition(player, p));
  if (named.length === 1) return { kind: 'link', mlbId: named[0].id, by: 'name' };
  if (named.length > 1)
    return review(
      `${named.length} MLB players share this name.`,
      named.map((p) => suggest(p, 'same name')),
    );

  const initials = sameSurnames.filter((p) => sameInitial(player, p));
  if (initials.length)
    return review(
      'No MLB player with this exact name.',
      initials.map((p) => suggest(p, 'same surname and initial')),
    );
  return review(`Not in MLB's player lists since ${index.since}.`);
}

export type PlannedLink = { playerId: string; mlbId: number; by: 'birthdate' | 'name'; birthDate: string | null };
export type PlannedReview = { playerId: string; note: string; suggestions: Suggestion[] };

/**
 * Match every player, then hold back any link that can't be right: an MLB id already linked to
 * another player (`taken`: id → that player's name), or one two players here both matched.
 */
export function planMatches(players: OurPlayer[], index: PeopleIndex, taken: Map<number, string>) {
  const matches = players.map((player) => ({ player, match: matchPlayer(player, index) }));
  const claims = new Map<number, number>();
  for (const { match } of matches) if (match.kind === 'link') claims.set(match.mlbId, (claims.get(match.mlbId) ?? 0) + 1);

  const links: PlannedLink[] = [];
  const reviews: PlannedReview[] = [];
  for (const { player, match } of matches) {
    if (match.kind === 'review') {
      reviews.push({ playerId: player.id, note: match.note, suggestions: match.suggestions });
      continue;
    }
    const person = index.byId.get(match.mlbId)!;
    const holder = taken.get(match.mlbId);
    // Nothing to offer: linking it would be refused. The commissioner decides which player is right.
    if (holder) reviews.push({ playerId: player.id, note: `MLB #${match.mlbId} (${suggest(person, '').fullName}) is already linked to ${holder}.`, suggestions: [] });
    else if (claims.get(match.mlbId)! > 1)
      reviews.push({ playerId: player.id, note: 'Matches the same MLB player as another unlinked player.', suggestions: [suggest(person, 'shared match')] });
    else links.push({ playerId: player.id, mlbId: match.mlbId, by: match.by, birthDate: birthDay(person) });
  }
  return { links, reviews };
}

export type LinkedPlayer = { id: string; firstName: string; lastName: string; birthdate: string | null; mlbId: number };

/**
 * Existing links whose MLB profile has another name or birthdate (PLAN S3b), each with who he
 * probably is instead, found as if he were unlinked. Players not in the lists are skipped.
 */
export function auditLinks(players: LinkedPlayer[], index: PeopleIndex) {
  return players.flatMap((p) => {
    const person = index.byId.get(p.mlbId);
    const note = person ? linkMismatch({ ...p, birthdate: p.birthdate ? new Date(`${p.birthdate}T00:00:00Z`) : null }, person) : null;
    if (!note) return [];
    const match = matchPlayer({ ...p, positions: [] }, index);
    const found = match.kind === 'link' ? [suggest(index.byId.get(match.mlbId)!, 'best match')] : match.suggestions;
    return [{ playerId: p.id, mlbId: p.mlbId, note, suggestions: found.filter((s) => s.mlbId !== p.mlbId) }];
  });
}
