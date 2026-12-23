// Use a draft pick: the signed-in user, never an id from the body. Who may pick, and when,
// lives in server/draft/service.ts (PLAN D1).
import { NextResponse } from 'next/server';
import { requireSession } from '@/server/auth';
import { makePick } from '@/server/draft/service';
import { MakePickBodySchema } from '@/server/draft/schemas';
import { parseBody, route } from '@/server/http';

export const POST = route(async (req: Request) => {
  const viewer = await requireSession();
  await makePick(viewer, await parseBody(req, MakePickBodySchema));
  return NextResponse.json({ message: 'Pick successfully made!' });
});
