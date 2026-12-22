// Where the trade builder starts: which teams are in the trade and which assets are already
// in it, from the link that opened it (a player's or pick's Trade button, the draft page, a
// counter). Pure, so those links can be tested. Browsing always starts on your own assets:
// choosing what to send is the next step (RH19, decided 2026-12-08).
import { addAsset, addTeam, emptyDraft, type AssetKind, type DraftAsset, type TradeDraft } from './trade-draft';

export type SetupInput = {
  /** From the server, so a direct link works before the session loads in the browser. */
  viewerTeamId: string;
  players: { id: string; teamId: string | null; isTradeLocked: boolean }[];
  picks: { id: string; currentTeamId: string; isTradeLocked: boolean }[];
  /** The trade being countered, when the viewer may see it. */
  counter?: { assets: DraftAsset[] } | null;
  /** Asked for from another team: it comes to you. */
  addPlayerId?: string;
  /** Another team's pick comes to you; your own goes to `partnerTeamId`. */
  addPickId?: string;
  partnerTeamId?: string;
};

export function builderSetup(input: SetupInput): { draft: TradeDraft; browsing: string } {
  const me = input.viewerTeamId;
  const locked = (kind: AssetKind, id: string) => (kind === 'PLAYER' ? input.players : input.picks).find((a) => a.id === id)?.isTradeLocked ?? true;
  let draft = emptyDraft(me);

  if (input.counter) {
    for (const a of input.counter.assets) {
      draft = addTeam(addTeam(draft, a.fromTeamId), a.toTeamId);
      // An asset another live trade now holds can't go in the counter.
      if (!locked(a.kind, a.id)) draft = addAsset(draft, a, a.toTeamId);
    }
    return { draft, browsing: me };
  }

  const partner = input.partnerTeamId && input.partnerTeamId !== me ? input.partnerTeamId : null;
  if (partner) draft = addTeam(draft, partner);

  const player = input.players.find((p) => p.id === input.addPlayerId);
  if (player?.teamId && player.teamId !== me) {
    draft = addTeam(draft, player.teamId);
    if (!player.isTradeLocked) draft = addAsset(draft, { kind: 'PLAYER', id: player.id, fromTeamId: player.teamId }, me);
  }

  const pick = input.picks.find((k) => k.id === input.addPickId);
  if (pick) {
    const to = pick.currentTeamId !== me ? me : partner;
    if (pick.currentTeamId !== me) draft = addTeam(draft, pick.currentTeamId);
    if (to && !pick.isTradeLocked) draft = addAsset(draft, { kind: 'PICK', id: pick.id, fromTeamId: pick.currentTeamId }, to);
  }

  return { draft, browsing: me };
}
