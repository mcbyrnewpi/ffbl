// Whether an MLB profile plausibly is this FFBL player, before a manager links them (owner,
// 2026-12-23: linking is self-service, so the server checks it). Linking decides minor league
// eligibility, so linking a veteran to some 20-year-old's profile would park him in the minors.
// Lenient where real names differ (accents, "Jr.", hyphenated or compound surnames, the name a
// player goes by) and strict where it matters: the surname, the first initial, the birthdate.
// The commissioner can link past a mismatch, for the rare genuine one. Pure.

type Player = { firstName: string; lastName: string; birthdate: Date | null };
type Profile = { firstName?: string; useName?: string; lastName?: string; useLastName?: string; fullName?: string; birthDate?: string };

const SUFFIXES = new Set(['jr', 'sr', 'ii', 'iii', 'iv', 'v']);

/** Lowercase words without accents or punctuation: "Smith-Njigba" → ["smith", "njigba"]. */
const words = (name: string | undefined): string[] =>
  (name ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z\s-]/g, '')
    .split(/[\s-]+/)
    .filter(Boolean);
// Suffixes come off surnames only: "Jr" is a first name too (JR Ritchie).
const surnameWords = (name: string | undefined) => words(name).filter((w) => !SUFFIXES.has(w));

// Every word of the shorter surname is in the longer ("Cruz" in "De La Cruz", "Smith" in
// "Smith-Njigba"), or they're the same letters run together ("Poncedeleon").
const sameSurname = (a: string[], b: string[]) => {
  if (!a.length || !b.length) return false;
  if (a.join('') === b.join('')) return true;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  return short.every((w) => long.includes(w));
};
const initial = (name: string | undefined) => words(name).join('')[0];

/** Why `profile` doesn't look like `player`, or null when it does. */
export function linkMismatch(player: Player, profile: Profile): string | null {
  const theirName = profile.fullName ?? `${profile.useName ?? profile.firstName ?? ''} ${profile.lastName ?? ''}`.trim();
  const ourName = `${player.firstName} ${player.lastName}`;

  const surname = [profile.lastName, profile.useLastName].some((n) => sameSurname(surnameWords(player.lastName), surnameWords(n)));
  const first = [profile.firstName, profile.useName].some((n) => initial(n) !== undefined && initial(n) === initial(player.firstName));
  if (!surname || !first) return `That MLB profile is ${theirName}, not ${ourName}.`;

  if (player.birthdate && profile.birthDate) {
    const ours = player.birthdate.toISOString().slice(0, 10);
    if (ours !== profile.birthDate.slice(0, 10)) return `That MLB profile is ${theirName}, born ${profile.birthDate.slice(0, 10)}, but ${ourName} was born ${ours}.`;
  }
  return null;
}
