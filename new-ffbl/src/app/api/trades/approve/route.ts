// src/app/api/trades/approve/route.ts
import { NextResponse } from 'next/server';
import { requireSession } from '@/server/auth';
import { forbidden, parseBody, route } from '@/server/http';
import { approveTrade } from '@/server/trades/engine';
import { tradeExecuted } from '@/server/trades/announce';
import { emailHeldTrade } from '@/server/trades/held-email';
import { ApproveBodySchema } from '@/server/trades/schemas';

// The approver is the signed-in user, never an id from the request body (PLAN S1).
// Only a team's primary manager approves (decided 2026-12-18). The rules and execution
// live in server/trades/engine.ts.
// Room for the AI analysis (verdict, then takes), which runs after the response (Next's after()).
export const maxDuration = 300;

export const POST = route(async (request: Request) => {
    const viewer = await requireSession();
    if (!viewer.isPrimaryManager || !viewer.teamId) throw forbidden("Only a team's primary manager can approve trades.");
    const body = await parseBody(request, ApproveBodySchema);

    const result = await approveTrade({ userId: viewer.id, teamId: viewer.teamId }, body);
    // A trade held for another team's moves: tell that team (owner, 2026-12-21).
    await emailHeldTrade(body.tradeId, result);

    // A completed trade: the league email now, the AI takes after the response (server/trades/announce.ts).
    if (result.executed) await tradeExecuted(body.tradeId);

    return NextResponse.json(result, { status: 200 });
});
