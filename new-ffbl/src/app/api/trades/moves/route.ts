// A team updates its corresponding moves on a trade every team has approved but that is
// held for its moves or roster, or confirms them after making room elsewhere. The trade
// then completes, or stays held for whichever team is still stuck. Rules in engine.ts.
import { NextResponse } from 'next/server';
import { requireSession } from '@/server/auth';
import { forbidden, parseBody, route } from '@/server/http';
import { updateMoves } from '@/server/trades/engine';
import { emailHeldTrade } from '@/server/trades/held-email';
import { UpdateMovesBodySchema } from '@/server/trades/schemas';

export const POST = route(async (request: Request) => {
  const viewer = await requireSession();
  if (!viewer.isPrimaryManager || !viewer.teamId) throw forbidden("Only a team's primary manager can respond to trades.");
  const body = await parseBody(request, UpdateMovesBodySchema);

  const result = await updateMoves({ userId: viewer.id, teamId: viewer.teamId }, body);
  await emailHeldTrade(body.tradeId, result);

  // AI coverage for the completed trade, as on approval (background; reworked in step 7, PLAN A2).
  if (result.executed) {
    fetch(`${new URL(request.url).origin}/api/ai/generate-trade-media`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tradeId: body.tradeId }),
    }).catch((err) => console.error('Failed to trigger AI Media:', err));
  }

  return NextResponse.json(result, { status: 200 });
});
