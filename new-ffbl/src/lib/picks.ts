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
 * What a pick row shows: a Trade button, the trade-closed note after the deadline, the
 * proposed-trade badge, or nothing. Visitors without a team see nothing, as on player rows.
 * Your own picks get no button: you offer them from the builder, as you do your players.
 */
export type PickAction = 'trade' | 'closed' | 'locked' | 'none';

export function pickAction(
  pick: { currentOwnerId: string; playerId: string | null; isTradeLocked: boolean },
  viewer: { viewerTeamId: string | null; deadlinePassed: boolean },
): PickAction {
  if (pick.playerId || !viewer.viewerTeamId) return 'none';
  if (pick.isTradeLocked) return 'locked';
  if (pick.currentOwnerId === viewer.viewerTeamId) return 'none';
  return viewer.deadlinePassed ? 'closed' : 'trade';
}
