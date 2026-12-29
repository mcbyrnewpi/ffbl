// A season's divisions (owner, 2026-12-29). The commissioner names them once per season in
// Commish Center → Standings, and each team's standings row picks one. Older seasons have no saved
// list; their names come from their standings rows, so nothing old is rewritten. Pure: reading and
// saving are in divisions-save.ts.

export const MAX_DIVISIONS = 8;
export const MAX_DIVISION_NAME = 60;

const unique = (names: (string | null)[]) => [...new Set(names.filter((n): n is string => Boolean(n)))].sort((a, b) => a.localeCompare(b));

/** The season's division names: its own list, else the ones its standings use, else last season's. */
export function divisionNames(input: { saved: string[]; standings: (string | null)[]; previous: string[] }): string[] {
  if (input.saved.length) return input.saved;
  const fromStandings = unique(input.standings);
  return fromStandings.length ? fromStandings : input.previous;
}

/** Where a team starts: its division this season, else last season's if that name still exists. */
export function teamDivision(input: { current: string | null; previous: string | null; names: string[] }): string | null {
  if (input.current) return input.current;
  return input.previous && input.names.includes(input.previous) ? input.previous : null;
}

export type DivisionEdit = { from: string | null; name: string };
export type DivisionEditResult = { ok: true; names: string[]; renames: { from: string; to: string }[] } | { ok: false; problem: string };

/**
 * The new list from the editor. `from` is the name a row had when the editor loaded (null for a new
 * one), so a rename can carry the teams in it along. `inUse` is the names standings rows use now.
 */
export function applyDivisionEdits(current: string[], edits: DivisionEdit[], inUse: Set<string>): DivisionEditResult {
  const names = edits.map((e) => e.name.trim());
  if (names.some((n) => !n)) return { ok: false, problem: 'Give every division a name.' };
  if (names.length > MAX_DIVISIONS) return { ok: false, problem: `A season can have at most ${MAX_DIVISIONS} divisions.` };
  if (names.some((n) => n.length > MAX_DIVISION_NAME)) return { ok: false, problem: `Keep division names to ${MAX_DIVISION_NAME} characters.` };
  const seen = new Set<string>();
  for (const n of names) {
    if (seen.has(n.toLowerCase())) return { ok: false, problem: `"${n}" is used twice.` };
    seen.add(n.toLowerCase());
  }
  const unknown = edits.find((e) => e.from !== null && !current.includes(e.from));
  if (unknown) return { ok: false, problem: `"${unknown.from}" isn't one of this season's divisions. Reload and try again.` };

  const kept = new Set(edits.map((e) => e.from).filter((f): f is string => f !== null));
  const removedInUse = current.filter((n) => !kept.has(n) && inUse.has(n));
  if (removedInUse.length) return { ok: false, problem: `Teams are still in ${removedInUse.join(', ')}. Move them to another division first.` };

  const renames = edits.flatMap((e, i) => (e.from !== null && e.from !== names[i] ? [{ from: e.from, to: names[i] }] : []));
  return { ok: true, names, renames };
}
