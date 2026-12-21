// src/lib/trade-utils.ts
import { needsMovesWindow, type MovesSettings } from './trade-moves';

export type AssetLike = { fromTeamId: string; toTeamId: string; playerId?: string | null; player?: PlayerLike | null; meta?: PlayerLike | null };
type PlayerLike = { level: string | null; status: string; firstName?: string; lastName?: string };

/** The players a team receives in a trade, as they are now. */
export function incomingPlayers(teamId: string, assets: AssetLike[]) {
  return assets.flatMap((a) => {
    const p = a.player ?? a.meta;
    if (a.toTeamId !== teamId || !a.playerId || !p) return [];
    const name = `${p.firstName ?? ''} ${p.lastName ?? ''}`.trim() || 'Unknown player';
    return [{ id: a.playerId, name, level: p.level, status: p.status }];
  });
}

export const outgoingPlayerIds = (teamId: string, assets: AssetLike[]) =>
  assets.flatMap((a) => (a.fromTeamId === teamId && a.playerId ? [a.playerId] : []));

/** Whether proposing or approving should open the moves window first (see needsMovesWindow). */
export async function checkNeedsCorrespondingMoves(teamId: string, assets: AssetLike[], settings: MovesSettings | null) {
  if (!settings) return false;
  const incoming = incomingPlayers(teamId, assets);
  if (incoming.some((p) => p.status === 'ACTIVE')) return true;
  try {
    const res = await fetch(`/api/rosters/${teamId}`);
    if (!res.ok) throw new Error('Failed to fetch roster');
    const data = await res.json();
    return needsMovesWindow({ roster: data.players ?? [], incoming, outgoingIds: outgoingPlayerIds(teamId, assets), settings });
  } catch (error) {
    // The server checks limits anyway, and says which one.
    console.error('Error evaluating roster limits:', error);
    return false;
  }
}
