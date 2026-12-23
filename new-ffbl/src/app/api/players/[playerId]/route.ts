// A roster move: the signed-in user, never an id from the body (PLAN S3). Who may make it and
// every rule live in server/roster/service.ts.
import { NextResponse } from 'next/server';
import { requireSession } from '@/server/auth';
import { parseBody, route } from '@/server/http';
import { movePlayer } from '@/server/roster/service';
import { MoveBodySchema } from '@/server/roster/schemas';

export const PATCH = route(async (request: Request, { params }: { params: Promise<{ playerId: string }> }) => {
  const viewer = await requireSession();
  const { playerId } = await params;
  const body = await parseBody(request, MoveBodySchema);
  return NextResponse.json(await movePlayer(viewer, { playerId, ...body }));
});
