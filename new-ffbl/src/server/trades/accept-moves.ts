// What the trade page's Your moves section needs, for a team that still has to approve or
// whose held trade waits on its moves: its roster, the players coming to it, which levels
// each may play (worked out here, so the page doesn't wait on a second request) and the
// league's limits. Rows are the trade builder's, so both screens show players the same way.
import { prisma } from '@/lib/prisma';
import type { Viewer } from '@/server/auth';
import { levelOptions, type LevelOption } from '@/server/roster/eligibility';
import { eligibilityFactsFromPlayer } from '@/server/roster/stats';
import type { MovesSettings } from '@/lib/trade-moves';
import { loadPlayerRows, movesSettings, type BuilderAsset, type BuilderPlayer } from './builder-data';
import { lockView } from './lock-view';
import { readStoredMoves, type CorrespondingMoves } from './schemas';

export type AcceptMoves = {
  /** Approving the offer, or changing the moves on a held trade. */
  mode: 'approve' | 'update';
  teamId: string;
  assets: BuilderAsset[];
  /** The team's roster today, players it gives away included. */
  roster: BuilderPlayer[];
  incoming: BuilderPlayer[];
  options: Record<string, LevelOption[]>;
  settings: MovesSettings;
  /** The team's earlier moves, on a held trade. */
  initialMoves: CorrespondingMoves | null;
};

/** Null when the viewer's team has nothing to do on this trade. */
export async function loadAcceptMoves(viewer: Viewer | null, tradeId: string, now: Date = new Date()): Promise<AcceptMoves | null> {
  const teamId = viewer?.teamId;
  if (!teamId) return null;
  const trade = await prisma.trade.findUnique({
    where: { id: tradeId },
    select: {
      id: true,
      status: true,
      expiresAt: true,
      assets: { select: { fromTeamId: true, toTeamId: true, playerId: true, draftPickId: true } },
      approvals: { select: { teamId: true, status: true, blockedAt: true, correspondingMoves: true } },
    },
  });
  if (!trade || trade.status !== 'PENDING' || (trade.expiresAt && trade.expiresAt <= now)) return null;

  const own = trade.approvals.find((a) => a.teamId === teamId);
  if (!own) return null;
  const allApproved = trade.approvals.every((a) => a.status === 'APPROVED');
  const mode = own.status !== 'APPROVED' ? 'approve' : allApproved && own.blockedAt ? 'update' : null;
  if (!mode) return null;

  const assets = trade.assets.flatMap((a): BuilderAsset[] =>
    a.fromTeamId && a.toTeamId && (a.playerId || a.draftPickId)
      ? [{ kind: a.playerId ? 'PLAYER' : 'PICK', id: (a.playerId ?? a.draftPickId)!, fromTeamId: a.fromTeamId, toTeamId: a.toTeamId }]
      : [],
  );
  const incomingIds = assets.filter((a) => a.kind === 'PLAYER' && a.toTeamId === teamId).map((a) => a.id);

  // This trade's own holds don't count: a held team may change the moves it made in it.
  const [locks, settings] = await Promise.all([lockView(viewer, now, trade.id), prisma.leagueSettings.findUnique({ where: { id: 1 } })]);
  const rows = await loadPlayerRows({ teamId, ids: incomingIds }, locks, now);
  const facts = await prisma.player.findMany({
    where: { id: { in: rows.map((p) => p.id) } },
    select: { id: true, mlbId: true, birthdate: true, mlbRawData: true },
  });

  return {
    mode,
    teamId,
    assets,
    roster: rows.filter((p) => p.teamId === teamId),
    incoming: rows.filter((p) => incomingIds.includes(p.id)),
    options: Object.fromEntries(facts.map((p) => [p.id, levelOptions(eligibilityFactsFromPlayer(p), now)])),
    settings: movesSettings(settings),
    initialMoves: mode === 'update' ? readStoredMoves(own.correspondingMoves) : null,
  };
}
