// Whether an MLB profile plausibly is this FFBL player, before a manager links them (owner,
// 2026-12-23: linking is self-service, so the server checks it). Linking decides minor league
// eligibility, so linking a veteran to some 20-year-old's profile would park him in the minors.
// Lenient where real names differ (accents, "Jr.", hyphenated or compound surnames, the name a
// player goes by) and strict where it matters: the surname, the first initial, the birthdate.
// The commissioner can link past a mismatch, for the rare genuine one. Pure.

import { sameSurname, sharesInitial, surnameWords } from './names';

type Player = { firstName: string; lastName: string; birthdate: Date | null };
type Profile = { firstName?: string; useName?: string; middleName?: string; lastName?: string; useLastName?: string; fullName?: string; birthDate?: string };

/** Why `profile` doesn't look like `player`, or null when it does. */
export function linkMismatch(player: Player, profile: Profile): string | null {
  const theirName = profile.fullName ?? `${profile.useName ?? profile.firstName ?? ''} ${profile.lastName ?? ''}`.trim();
  const ourName = `${player.firstName} ${player.lastName}`;

  const surname = [profile.lastName, profile.useLastName].some((n) => sameSurname(surnameWords(player.lastName), surnameWords(n)));
  const first = sharesInitial(player.firstName, [profile.firstName, profile.useName, profile.middleName]);
  if (!surname || !first) return `That MLB profile is ${theirName}, not ${ourName}.`;

  if (player.birthdate && profile.birthDate) {
    const ours = player.birthdate.toISOString().slice(0, 10);
    if (ours !== profile.birthDate.slice(0, 10)) return `That MLB profile is ${theirName}, born ${profile.birthDate.slice(0, 10)}, but ${ourName} was born ${ours}.`;
  }
  return null;
}
