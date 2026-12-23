// What the trade screens show for a trade every team has approved but that is held for a
// team's moves (owner, 2026-12-21). Pure. Other teams see only who it's waiting on; the
// stuck team's own problem is worked out live on the trade page (stuckTeams in engine.ts).

type ApprovalView = { teamId: string; status: string; blockedAt: Date | null };

export type HeldView = {
  held: boolean;
  /** Teams the held trade is waiting on. */
  waitingOn: string[];
  /** Whether the viewer's team is one of them. */
  ownStuck: boolean;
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
    lapsedBy: status === 'EXPIRED' ? blocked : [],
  };
}

/** The short status line for a held trade: "Approved · waiting on your roster moves". */
export function heldLine(view: Pick<HeldView, 'waitingOn' | 'ownStuck'>): string {
  if (view.ownStuck) return 'Approved · waiting on your roster moves';
  if (view.waitingOn.length === 0) return 'Approved · waiting on roster moves';
  return `Approved · waiting on roster moves from ${view.waitingOn.join(' and ')}`;
}

/** When a held team's moves are due: the offer's expiry, or the trade deadline if sooner. */
export function movesDue(expiresAt: Date | null, deadline: Date | null): Date | null {
  if (expiresAt && deadline) return deadline < expiresAt ? deadline : expiresAt;
  return expiresAt ?? deadline;
}
