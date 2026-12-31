// A team updates its corresponding moves on a trade every team has approved but that is
// held for its moves or roster, or confirms them after making room elsewhere. The trade
// then completes, or stays held for whichever team is still stuck. Rules in engine.ts.
import { NextResponse } from 'next/server';
import { requireSession } from '@/server/auth';
import { forbidden, parseBody, route } from '@/server/http';
import { updateMoves } from '@/server/trades/engine';
import { tradeExecuted } from '@/server/trades/announce';
import { emailHeldTrade } from '@/server/trades/held-email';
import { UpdateMovesBodySchema } from '@/server/trades/schemas';

// Room for the AI analysis (verdict, then takes), which runs after the response (Next's after()).
export const maxDuration = 300;

export const POST = route(async (request: Request) => {
  const viewer = await requireSession();
  if (!viewer.isPrimaryManager || !viewer.teamId) throw forbidden("Only a team's primary manager can respond to trades.");
  const body = await parseBody(request, UpdateMovesBodySchema);

  const result = await updateMoves({ userId: viewer.id, teamId: viewer.teamId }, body);
  await emailHeldTrade(body.tradeId, result);

  // A completed trade: the league email now, the AI takes after the response (server/trades/announce.ts).
  if (result.executed) await tradeExecuted(body.tradeId);

  return NextResponse.json(result, { status: 200 });
});
