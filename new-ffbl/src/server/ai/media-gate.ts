// Who may run the trade write-up (PLAN S5), until step 7 replaces the route. The server calls it
// over HTTP right after a trade completes, with no session, and that run also emails the league.
// So the automatic run is allowed once, soon after the trade closes; Regenerate (isManual, no
// email) is the commissioner's.
export const AUTO_WINDOW_MS = 10 * 60 * 1000;

export function tradeMediaRefusal(
  input: { isManual: boolean; isCommish: boolean; trade: { aiAnalysis: unknown; closedAt: Date | null } },
  now: Date,
): { status: 401 | 403 | 409; error: string } | null {
  if (input.isManual) return input.isCommish ? null : { status: 403, error: 'Commissioner only.' };
  if (input.trade.aiAnalysis != null) return { status: 409, error: 'This trade already has its write-up.' };
  const closed = input.trade.closedAt?.getTime();
  if (closed === undefined || now.getTime() - closed > AUTO_WINDOW_MS) return { status: 409, error: 'The automatic write-up only runs right after a trade completes.' };
  return null;
}
