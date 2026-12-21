// What the trade screens show for a trade every team has approved but that is held for a
// team's moves (owner, 2026-12-21). Pure. Other teams see only who it's waiting on; the
// stuck team's own problem is worked out live on the trade page (stuckTeams in engine.ts).
import { readStoredMoves, type CorrespondingMoves } from './schemas';

type ApprovalView = { teamId: string; status: string; blockedAt: Date | null; correspondingMoves: unknown };

export type HeldView = {
  held: boolean;
  /** Teams the held trade is waiting on. */
  waitingOn: string[];
  /** Whether the viewer's team is one of them. */
  ownStuck: boolean;
  /** The viewer's stored moves, to start the moves window from. */
  ownMoves: CorrespondingMoves;
  /** For an expired trade that every team approved: the teams that didn't adjust in time. */
  lapsedBy: string[];
};

/** `status` is the displayed status (see expiry.ts), so an overdue offer counts as expired. */
export function heldView(status: string, approvals: ApprovalView[], teamNames: Record<string, string>, viewerTeamId?: string): HeldView {
  const allApproved = approvals.length > 0 && approvals.every((a) => a.status === 'APPROVED');
  const blocked = allApproved ? approvals.filter((a) => a.blockedAt).map((a) => teamNames[a.teamId] ?? 'A team') : [];
  const own = approvals.find((a) => a.teamId === viewerTeamId);
  const held = status === 'PENDING' && allApproved;
  return {
    held,
    waitingOn: held ? blocked : [],
    ownStuck: held && Boolean(own?.blockedAt),
    ownMoves: readStoredMoves(own?.correspondingMoves),
    lapsedBy: status === 'EXPIRED' ? blocked : [],
  };
}
