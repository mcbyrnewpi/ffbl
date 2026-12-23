// Why an offer was cancelled automatically, for the trade page. Null when a person cancelled it
// (declined, withdrew, countered): the status says enough.

type Notice = {
  cancelReason: string | null;
  cancelledByTeam: { name: string } | null;
  assets: { pickNameSnapshot: string | null; draftPick: { playerId: string | null; forfeitedAt: Date | null } | null }[];
};

export function cancelNotice({ cancelReason, cancelledByTeam, assets }: Notice): string | null {
  const team = cancelledByTeam?.name ?? 'A team';
  // The pick as it stands now; if it was undone or restored since, fall back to "a pick".
  const pickName = (match: (p: NonNullable<Notice['assets'][number]['draftPick']>) => boolean) => assets.find((a) => a.draftPick && match(a.draftPick))?.pickNameSnapshot ?? null;

  switch (cancelReason) {
    case 'PICK_USED': {
      const name = pickName((p) => p.playerId !== null);
      return name ? `${team} used ${name} in the draft.` : `${team} used a pick in this offer in the draft.`;
    }
    case 'PICK_FORFEITED': {
      const name = pickName((p) => p.forfeitedAt !== null);
      return `${name ?? 'A pick in this offer'} was forfeited by the commissioner.`;
    }
    case 'ASSET_UNAVAILABLE':
      return `${team} committed a player or pick in this offer to another trade.`;
    default:
      return null;
  }
}
