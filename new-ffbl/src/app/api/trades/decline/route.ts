// src/app/api/trades/decline/route.ts
import { NextResponse } from 'next/server';
import { requireSession } from '@/server/auth';
import { forbidden, parseBody, route } from '@/server/http';
import { declineTrade } from '@/server/trades/engine';
import { DeclineBodySchema } from '@/server/trades/schemas';

// Declining (a receiving team) or withdrawing (the proposer) is done by the signed-in
// user, never an id from the request body (PLAN S1). Primary managers only (2026-12-18).
export const POST = route(async (request: Request) => {
    const viewer = await requireSession();
    if (!viewer.isPrimaryManager || !viewer.teamId) {
      throw forbidden("Only a team's primary manager can decline or withdraw trades.");
    }
    const body = await parseBody(request, DeclineBodySchema);

    const { status, tradeId } = await declineTrade({ userId: viewer.id, teamId: viewer.teamId }, body);
    return NextResponse.json({ status, tradeId }, { status: 200 });
});
