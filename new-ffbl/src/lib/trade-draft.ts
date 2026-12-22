// A trade being built: which teams are in it and which assets go where, plus each team's
// roster before and after. Pure, so the builder's behaviour can be tested without a screen.
// The counting is the same code Your moves and the server use (lib/trade-moves).
import { countRoster, type RosterCounts } from '@/server/roster/limits';
import type { ProjectedPlayer } from '@/server/trades/projection';
import type { CorrespondingMoves } from '@/server/trades/schemas';
import type { LevelOption } from '@/server/roster/eligibility';
import { legalLevels } from './roster-menu';
import { choicesFromMoves, missingPlacements, rosterAfter, toMoves, type MovesSettings, type OwnChoice, type Placement } from './trade-moves';

const NO_MOVES: CorrespondingMoves = { drops: [], levelChanges: [], statusChanges: [], placements: [] };

export type AssetKind = 'PLAYER' | 'PICK';
export type DraftAsset = { kind: AssetKind; id: string; fromTeamId: string; toTeamId: string };
/** `teamIds[0]` is the viewer's own team, which can't be removed. */
export type TradeDraft = { teamIds: string[]; assets: DraftAsset[] };

export const emptyDraft = (viewerTeamId: string): TradeDraft => ({ teamIds: [viewerTeamId], assets: [] });

export function addTeam(draft: TradeDraft, teamId: string): TradeDraft {
  return draft.teamIds.includes(teamId) ? draft : { ...draft, teamIds: [...draft.teamIds, teamId] };
}

/** Every other team in the trade can receive an asset. */
export const receiversFor = (draft: TradeDraft, fromTeamId: string): string[] => draft.teamIds.filter((id) => id !== fromTeamId);

/** Sends an asset to `toTeamId`, moving it if it's already in the trade, and brings its team in. */
export function addAsset(draft: TradeDraft, asset: Omit<DraftAsset, 'toTeamId'>, toTeamId: string): TradeDraft {
  if (asset.fromTeamId === toTeamId) return draft;
  const withTeams = addTeam(addTeam(draft, asset.fromTeamId), toTeamId);
  return {
    ...withTeams,
    assets: [...withTeams.assets.filter((a) => a.id !== asset.id), { ...asset, toTeamId }],
  };
}

export const removeAsset = (draft: TradeDraft, assetId: string): TradeDraft => ({
  ...draft,
  assets: draft.assets.filter((a) => a.id !== assetId),
});

/** Takes a team out with everything it sends or receives. The viewer's own team stays. */
export function removeTeam(draft: TradeDraft, teamId: string): TradeDraft {
  if (teamId === draft.teamIds[0]) return draft;
  return {
    teamIds: draft.teamIds.filter((id) => id !== teamId),
    assets: draft.assets.filter((a) => a.fromTeamId !== teamId && a.toTeamId !== teamId),
  };
}

const ROWS: { key: keyof RosterCounts; label: string; limit: (s: MovesSettings) => number | null }[] = [
  { key: 'MLB', label: 'MLB', limit: (s) => s.mlbLimit },
  { key: 'AAA', label: 'AAA', limit: (s) => s.aaaLimit },
  { key: 'AA', label: 'AA', limit: (s) => s.aaLimit },
  { key: 'A', label: 'A', limit: (s) => s.aLimit },
  { key: 'IL', label: 'IL', limit: (s) => s.ilLimit },
  { key: 'IL_60', label: '60-day IL', limit: (s) => s.il60Limit },
  { key: 'NA', label: 'NA', limit: (s) => s.naLimit },
];

export type ImpactRow = { key: keyof RosterCounts; label: string; before: number; after: number; limit: number | null; over: number };

/**
 * A team's roster counts before and after the trade alone, with no corresponding moves.
 * Incoming players count where they are now: their new level is chosen later.
 */
export function rosterImpact(
  draft: TradeDraft,
  teamId: string,
  rosters: Record<string, ProjectedPlayer[]>,
  settings: MovesSettings,
  moves: CorrespondingMoves = NO_MOVES,
): { rows: ImpactRow[]; overCount: number } {
  const players = draft.assets.filter((a) => a.kind === 'PLAYER');
  const incomingIds = new Set(players.filter((a) => a.toTeamId === teamId).map((a) => a.id));
  const incoming = Object.values(rosters)
    .flat()
    .filter((p) => incomingIds.has(p.id));
  const roster = rosters[teamId] ?? [];
  const before = countRoster(roster);
  const { counts: after } = rosterAfter({
    roster,
    incoming,
    outgoingIds: players.filter((a) => a.fromTeamId === teamId).map((a) => a.id),
    moves,
    settings,
  });

  const rows = ROWS.map(({ key, label, limit }) => {
    const max = limit(settings);
    const over = settings.enforceRosterLimits && max !== null ? Math.max(0, after[key] - max) : 0;
    return { key, label, before: before[key], after: after[key], limit: max, over };
  });
  return { rows, overCount: rows.filter((r) => r.over > 0).length };
}

/**
 * Your corresponding moves from what you've chosen on the review step, and the incoming
 * players still waiting for a level. Choices for players no longer in play (taken out of the
 * trade, or leaving in it) are left out, so going back to edit can't leave a stale move.
 */
export function yourMoves(
  draft: TradeDraft,
  teamId: string,
  rosters: Record<string, ProjectedPlayer[]>,
  own: Record<string, OwnChoice>,
  placements: Record<string, Placement>,
): { moves: CorrespondingMoves; missing: string[] } {
  const players = draft.assets.filter((a) => a.kind === 'PLAYER');
  const outgoing = new Set(players.filter((a) => a.fromTeamId === teamId).map((a) => a.id));
  const incomingIds = new Set(players.filter((a) => a.toTeamId === teamId).map((a) => a.id));
  const roster = (rosters[teamId] ?? []).filter((p) => !outgoing.has(p.id));
  const incoming = Object.values(rosters)
    .flat()
    .filter((p) => incomingIds.has(p.id));

  const keptOwn = Object.fromEntries(Object.entries(own).filter(([id, c]) => c && roster.some((p) => p.id === id)));
  const keptPlacements = Object.fromEntries(Object.entries(placements).filter(([id]) => incomingIds.has(id)));
  return { moves: toMoves(keptOwn, roster, keptPlacements), missing: missingPlacements(incoming, keptPlacements) };
}

/**
 * Levels to fill in for incoming players with only one level open to them, so there's no
 * choice to make. Levels already chosen are left alone, and nothing is guessed for a player
 * whose options didn't load.
 */
export function onlyLevels(incomingIds: string[], options: Record<string, LevelOption[]>, placements: Record<string, Placement>): Record<string, Placement> {
  const filled: Record<string, Placement> = {};
  for (const id of incomingIds) {
    if (placements[id] || !options[id]) continue;
    const legal = legalLevels(options[id]);
    if (legal.length === 1) filled[id] = legal[0];
  }
  return filled;
}

/**
 * Where the trade page's Your moves start: a held team's earlier moves, then a level for any
 * incoming player with only one open to him.
 */
export function startingMoves(input: { roster: ProjectedPlayer[]; incomingIds: string[]; options: Record<string, LevelOption[]>; initialMoves: CorrespondingMoves | null }): {
  own: Record<string, OwnChoice>;
  placements: Record<string, Placement>;
} {
  const earlier = input.initialMoves ? choicesFromMoves(input.initialMoves, input.roster) : { own: {}, placements: {} };
  return { own: earlier.own, placements: { ...earlier.placements, ...onlyLevels(input.incomingIds, input.options, earlier.placements) } };
}
