// How draft picks are named and what a pick row offers. Pure, shared by the team picks
// table and the trade builder.

const ordinal = (n: number) => ['st', 'nd', 'rd'][(((n + 90) % 100) - 10) % 10 - 1] || 'th';

/** "2027 1st". */
export const pickName = (pick: { year: number; round: number }) => `${pick.year} ${pick.round}${ordinal(pick.round)}`;

/**
 * "2027 1st", or "2027 1st · via Monk's Café" when another team holds the pick. A team
 * holding several firsts in one year can only tell them apart by where they came from.
 */
export function pickLabel(
  pick: { year: number; round: number; originalOwnerId: string; currentOwnerId: string },
  originalTeamName: string | null | undefined,
): string {
  const name = pickName(pick);
  return pick.originalOwnerId !== pick.currentOwnerId && originalTeamName ? `${name} · via ${originalTeamName}` : name;
}

/**
 * "Bullet Club's 2028 3rd · pick #3": the name trades, history and messages use. A pick changes
 * hands, so it's named by its original team, which never changes ("via" would repeat the team
 * it came from). Team names ending in s take a bare apostrophe: "Chinballs' 2027 1st". The
 * position comes from `spot`, or the saved pick number when no spot is given.
 */
export function pickTradeName(
  pick: { year: number; round: number; pickNumber?: number | null },
  originalTeamName: string | null | undefined,
  spot?: PickSpot | null,
): string {
  const name = originalTeamName ? `${originalTeamName}${originalTeamName.endsWith('s') ? "'" : "'s"} ${pickName(pick)}` : pickName(pick);
  const at = spot ?? (pick.pickNumber ? { overall: pick.pickNumber, estimated: false } : null);
  return at ? `${name} · ${pickSpotText(at)}` : name;
}

// ---------------------------------------------------------------------------------
// Draft position (5d). The order is linear: a team's slot is the same in every round, so
// with 16 teams slot 3 picks 3, 19, 35, ... Saved pick numbers are final; before the order
// is saved the next draft is estimated from the standings, worst rank first.
// ---------------------------------------------------------------------------------

/** Where a pick falls in its draft, overall. */
export type PickSpot = { overall: number; estimated: boolean };

/** Each team's estimated slot in the next draft. */
export type DraftSlots = { year: number; teamCount: number; slot: Map<string, number> };

/** Worst rank first, ties by name. Null until every team has a rank: half an order misleads. */
export function draftSlots(year: number, teams: { id: string; name: string }[], rank: Map<string, number>): DraftSlots | null {
  if (teams.length === 0 || teams.some((t) => !rank.has(t.id))) return null;
  const ordered = [...teams].sort((x, y) => rank.get(y.id)! - rank.get(x.id)! || x.name.localeCompare(y.name));
  return { year, teamCount: teams.length, slot: new Map(ordered.map((t, i) => [t.id, i + 1])) };
}

export function pickSpot(pick: { year: number; round: number; pickNumber: number | null; originalOwnerId: string }, slots: DraftSlots | null): PickSpot | null {
  if (pick.pickNumber) return { overall: pick.pickNumber, estimated: false };
  const slot = slots && pick.year === slots.year ? slots.slot.get(pick.originalOwnerId) : undefined;
  return slot && slots ? { overall: (pick.round - 1) * slots.teamCount + slot, estimated: true } : null;
}

/** "pick #3", or "est. pick #3" before the order is saved. */
export const pickSpotText = (spot: PickSpot) => `${spot.estimated ? 'est. ' : ''}pick #${spot.overall}`;

// ---------------------------------------------------------------------------------
// Pick search: "1st overall", "pick 3", "#3", "round 1", "2028 1st", team names.
// ---------------------------------------------------------------------------------

const NUMBER_WORDS: Record<string, number> = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5 };
const NUM = String.raw`(\d+(?:st|nd|rd|th)?|first|second|third|fourth|fifth)`;
const toNumber = (s: string) => NUMBER_WORDS[s] ?? parseInt(s, 10);

type PickTerms = { overall: number[]; round: number[]; year: number[]; bare: number[]; words: string[]; pickWord: boolean };

function pickTerms(query: string): PickTerms {
  const t: PickTerms = { overall: [], round: [], year: [], bare: [], words: [], pickWord: false };
  let rest = ` ${query.toLowerCase().trim()} `;
  const take = (re: RegExp, into: number[] | null) => {
    rest = rest.replace(re, (_m, n: string) => {
      if (into) into.push(toNumber(n));
      return ' ';
    });
  };
  take(new RegExp(String.raw`\s${NUM}\s+overall(?=\s)`, 'g'), t.overall);
  take(/\spick\s*#?\s*(\d+)(?=\s)/g, t.overall);
  take(/#(\d+)/g, t.overall);
  take(/\s(?:round|rd)\s*(\d+)(?=\s)/g, t.round);
  take(new RegExp(String.raw`\s${NUM}\s+round(?=\s)`, 'g'), t.round);
  take(/\s(\d+(?:st|nd|rd|th)|first|second|third|fourth|fifth)(?=\s)/g, t.round);
  take(/\s(20\d\d)(?=\s)/g, t.year);
  if (/\spicks?(?=\s)/.test(rest)) t.pickWord = true;
  rest = rest.replace(/\s(?:picks?|est\.?|overall|round)(?=\s)/g, ' ');
  take(/\s(\d+)(?=\s)/g, t.bare);
  t.words = rest.split(/\s+/).filter(Boolean);
  return t;
}

/** Whether a search is about picks, so ⌘K shows picks only when asked for. */
export function isPickQuery(query: string): boolean {
  const t = pickTerms(query);
  return t.pickWord || t.overall.length + t.round.length + t.year.length > 0;
}

export function pickMatches(
  query: string,
  pick: { year: number; round: number; spot: PickSpot | null; originalTeamName: string | null | undefined; currentTeamName?: string | null },
): boolean {
  const t = pickTerms(query);
  const text = `${pickTradeName(pick, pick.originalTeamName)} ${pick.currentTeamName ?? ''}`.toLowerCase();
  const overall = pick.spot?.overall;
  return (
    t.overall.every((n) => overall === n) &&
    t.round.every((n) => pick.round === n) &&
    t.year.every((n) => pick.year === n) &&
    t.bare.every((n) => overall === n || text.includes(String(n))) &&
    t.words.every((w) => text.includes(w))
  );
}

/**
 * What a pick row shows: a Trade button, the trade-closed note after the deadline, the
 * proposed-trade badge, or nothing. Visitors without a team see nothing, as on player rows.
 * Your own picks get no button: you offer them from the builder, as you do your players.
 */
export type PickAction = 'trade' | 'closed' | 'locked' | 'none';

export function pickAction(
  pick: { currentOwnerId: string; playerId: string | null; isTradeLocked: boolean; forfeitedAt?: Date | string | null },
  viewer: { viewerTeamId: string | null; deadlinePassed: boolean },
): PickAction {
  if (pick.playerId || pick.forfeitedAt || !viewer.viewerTeamId) return 'none';
  if (pick.isTradeLocked) return 'locked';
  if (pick.currentOwnerId === viewer.viewerTeamId) return 'none';
  return viewer.deadlinePassed ? 'closed' : 'trade';
}
