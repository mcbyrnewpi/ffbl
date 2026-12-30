// Whether MLB's data says a player has retired, or has come back (PLAN 6.3). Once copied into the
// player sync, the MLB search and the import route; now one rule, tested. Pure.

type Transaction = { typeCode?: string; typeDesc?: string; date?: string; effectiveDate?: string };
export type RetireFacts = {
  id?: number;
  active?: boolean;
  lastPlayedDate?: string;
  status?: { code?: string; description?: string };
  transactions?: Transaction[];
};

const yearOf = (date: string | undefined) => (date ? parseInt(date.slice(0, 4), 10) : NaN);
const when = (t: Transaction) => new Date(t.effectiveDate || t.date || 0).getTime();

/**
 * Three signs, in order: MLB says retired; his latest transaction is a retirement (Pujols, who
 * MLB still lists as active); or he's inactive and hasn't played in two years (Lofton, who just
 * faded away). The last is a guess, so isPlayingAgain can undo it.
 */
export function isRetired(person: RetireFacts, now: Date): boolean {
  if (person.status?.code === 'RM' || person.status?.description === 'Retired') return true;
  const latest = [...(person.transactions ?? [])].sort((a, b) => when(b) - when(a))[0];
  if (latest && (latest.typeCode === 'RET' || latest.typeDesc === 'Retired')) return true;
  return person.active === false && now.getUTCFullYear() - yearOf(person.lastPlayedDate) >= 2;
}

/**
 * MLB lists him as active, and if it gives a last game, that was this season or last. MLB only
 * sends lastPlayedDate once a player goes inactive, so an active player usually has none.
 */
export function isPlayingAgain(person: RetireFacts, now: Date): boolean {
  if (person.active !== true) return false;
  return !person.lastPlayedDate || now.getUTCFullYear() - yearOf(person.lastPlayedDate) <= 1;
}

/**
 * What the player sync changes. It only ever retires or unretires: any other status (a manager's
 * IL or NA choice) is left alone. Unretiring needs more than "not retired": he must be playing.
 */
export function syncStatusChange(status: string, person: RetireFacts, now: Date): 'RETIRE' | 'UNRETIRE' | null {
  if (status !== 'RETIRED') return isRetired(person, now) ? 'RETIRE' : null;
  return !isRetired(person, now) && isPlayingAgain(person, now) ? 'UNRETIRE' : null;
}
