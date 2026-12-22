// Where the trade builder starts: which teams are in the trade, which block each asset
// starts in, and whose assets the browser shows. Pure, so the links into the builder
// (a player's or pick's Trade button, the draft page, a counter) can be tested.

type AssetType = 'PLAYER' | 'PICK';

export type SetupInput = {
  /** From the server, so a direct link works before the session loads in the browser. */
  viewerTeamId: string;
  teams: { id: string }[];
  players: { id: string; teamId: string | null }[];
  picks: { id: string; currentOwnerId: string }[];
  counter?: { assets: { fromTeamId: string; toTeamId: string; playerId: string | null; draftPickId: string | null }[] } | null;
  /** Asked for from another team: it goes in the viewer's block. */
  addPlayerId?: string;
  /** Another team's pick goes in the viewer's block; the viewer's own goes to `partnerTeamId`. */
  addPickId?: string;
  partnerTeamId?: string;
};

export type Setup = {
  involvedTeamIds: string[];
  viewingTeamId: string;
  zoneOf: (type: AssetType, dbId: string, isLocked: boolean) => string;
};

const block = (teamId: string) => `trade-block-${teamId}`;

export function builderSetup(input: SetupInput): Setup {
  const me = input.viewerTeamId;
  const partner = input.partnerTeamId && input.partnerTeamId !== me ? input.partnerTeamId : null;

  // The team holding the asset asked for, when it isn't the viewer's.
  const playerTeam = input.players.find((p) => p.id === input.addPlayerId)?.teamId ?? null;
  const pickTeam = input.picks.find((k) => k.id === input.addPickId)?.currentOwnerId ?? null;
  const askedFrom = [playerTeam, pickTeam].find((t): t is string => Boolean(t) && t !== me) ?? null;

  let involvedTeamIds: string[];
  if (input.counter) {
    const teams = [...new Set(input.counter.assets.flatMap((a) => [a.fromTeamId, a.toTeamId]))];
    involvedTeamIds = teams.includes(me) ? teams : [...teams, me];
  } else {
    involvedTeamIds = [...new Set([me, partner, askedFrom].filter((t): t is string => Boolean(t)))];
  }

  const zoneOf = (type: AssetType, dbId: string, isLocked: boolean): string => {
    if (isLocked) return 'roster';
    if (input.counter) {
      const asset = input.counter.assets.find((a) => (type === 'PLAYER' ? a.playerId : a.draftPickId) === dbId);
      return asset ? block(asset.toTeamId) : 'roster';
    }
    if (type === 'PLAYER' && dbId === input.addPlayerId && playerTeam && playerTeam !== me) return block(me);
    if (type === 'PICK' && dbId === input.addPickId && pickTeam) {
      if (pickTeam !== me) return block(me);
      if (partner) return block(partner);
    }
    return 'roster';
  };

  // The browser opens on the viewer's own assets: choosing what to send is the next step
  // (RH19, decided 2026-12-08).
  const viewingTeamId = me || input.teams[0]?.id || '';

  return { involvedTeamIds, viewingTeamId, zoneOf };
}
