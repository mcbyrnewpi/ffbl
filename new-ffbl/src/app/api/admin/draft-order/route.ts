// The draft order: GET loads it, PATCH saves it. Commissioner only; the rules are in
// server/draft/order.ts.
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireCommish } from '@/server/auth';
import { loadDraftOrder, saveDraftOrder } from '@/server/draft/order';
import { parseBody, route } from '@/server/http';

const DraftOrderBody = z.object({
  year: z.coerce.number().int().min(2000).max(2100),
  orderedTeamIds: z.array(z.string().min(1)).min(1).max(64),
});

export const GET = route(async () => {
  await requireCommish();
  return NextResponse.json(await loadDraftOrder());
});

export const PATCH = route(async (req: Request) => {
  const viewer = await requireCommish();
  await saveDraftOrder(viewer, await parseBody(req, DraftOrderBody));
  return NextResponse.json({ message: 'Draft order saved.' });
});
