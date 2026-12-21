// src/app/api/trades/approve/route.ts
import { NextResponse } from 'next/server';
import { requireSession } from '@/server/auth';
import { forbidden, parseBody, route } from '@/server/http';
import { approveTrade } from '@/server/trades/engine';
import { emailHeldTrade } from '@/server/trades/held-email';
import { ApproveBodySchema } from '@/server/trades/schemas';

// The approver is the signed-in user, never an id from the request body (PLAN S1).
// Only a team's primary manager approves (decided 2026-12-18). The rules and execution
// live in server/trades/engine.ts.
export const POST = route(async (request: Request) => {
    const viewer = await requireSession();
    if (!viewer.isPrimaryManager || !viewer.teamId) throw forbidden("Only a team's primary manager can approve trades.");
    const body = await parseBody(request, ApproveBodySchema);

    const result = await approveTrade({ userId: viewer.id, teamId: viewer.teamId }, body);
    // A trade held for another team's moves: tell that team (owner, 2026-12-21).
    await emailHeldTrade(body.tradeId, result);

    // AI coverage for the completed trade (background; reworked in step 7, PLAN A2).
    if (result.executed) {
      const baseUrl = new URL(request.url).origin;
      fetch(`${baseUrl}/api/ai/generate-trade-media`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tradeId: body.tradeId })
      }).catch(err => console.error("Failed to trigger AI Media:", err));
    }

    return NextResponse.json(result, { status: 200 });
});
