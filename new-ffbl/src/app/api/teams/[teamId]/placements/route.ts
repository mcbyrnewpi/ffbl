// Give players with no level (draftees, PLAN R6) their levels. Rules live in server/roster/placement.ts.
import { NextResponse } from 'next/server';
import { requireSession } from '@/server/auth';
import { parseBody, route } from '@/server/http';
import { placePlayers } from '@/server/roster/placement';
import { PlacementsBodySchema } from '@/server/roster/schemas';

export const POST = route(async (req: Request, { params }: { params: Promise<{ teamId: string }> }) => {
  const viewer = await requireSession();
  const { placements } = await parseBody(req, PlacementsBodySchema);
  await placePlayers(viewer, (await params).teamId, placements);
  return NextResponse.json({ message: 'Players placed.' });
});
