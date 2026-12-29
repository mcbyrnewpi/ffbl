// Pick search for ⌘K (5d): "1st overall", "pick 3", "round 1", "Bullet Club 1st". Each result
// names the pick with its draft position and its owner, plus what the viewer can do with it, so
// a manager can go straight from "who has the first pick?" to an offer.
import { prisma } from '@/lib/prisma';
import { isPickQuery, pickAction, pickMatches, pickSpot, pickTradeName, type PickAction, type PickSpot } from '@/lib/picks';
import type { Viewer } from '@/server/auth';
import { loadDraftSlots } from '@/server/draft/order';
import { loadLeagueState } from '@/server/season/load';
import { deadlinePassed } from '@/server/season/state';
import { withPickTradeLocks } from '@/server/trades/lock-view';

export type PickResult = {
  id: string;
  name: string;
  spot: PickSpot | null;
  currentTeamId: string;
  currentTeamName: string;
  action: PickAction;
  pendingTradeId: string | null;
};

const LIMIT = 8;

export async function searchPicks(viewer: Viewer | null, query: string, now: Date = new Date()): Promise<PickResult[]> {
  if (!isPickQuery(query)) return [];
  const [picks, slots, league] = await Promise.all([
    prisma.draftPick.findMany({
      where: { playerId: null, forfeitedAt: null }, // used and forfeited picks aren't up for grabs
      include: { originalOwner: { select: { name: true } }, currentOwner: { select: { name: true } } },
    }),
    loadDraftSlots(),
    loadLeagueState(),
  ]);

  const found = picks
    .map((k) => ({ ...k, spot: pickSpot(k, slots) }))
    .filter((k) => pickMatches(query, { ...k, originalTeamName: k.originalOwner.name, currentTeamName: k.currentOwner.name }))
    .sort(
      (x, y) => x.year - y.year || x.round - y.round || (x.spot?.overall ?? Infinity) - (y.spot?.overall ?? Infinity) || x.originalOwner.name.localeCompare(y.originalOwner.name),
    )
    .slice(0, LIMIT);

  const closed = deadlinePassed(league, now);
  return (await withPickTradeLocks(found, viewer, now)).map((k) => ({
    id: k.id,
    name: pickTradeName(k, k.originalOwner.name, k.spot),
    spot: k.spot,
    currentTeamId: k.currentOwnerId,
    currentTeamName: k.currentOwner.name,
    action: pickAction(k, { viewerTeamId: viewer?.teamId ?? null, deadlinePassed: closed }),
    pendingTradeId: k.pendingTradeId,
  }));
}
