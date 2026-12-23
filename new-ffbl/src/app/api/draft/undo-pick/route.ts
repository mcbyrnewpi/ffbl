// Undo a draft pick (commissioner only; see server/draft/service.ts).
import { NextResponse } from 'next/server';
import { requireSession } from '@/server/auth';
import { undoPick } from '@/server/draft/service';
import { UndoPickBodySchema } from '@/server/draft/schemas';
import { parseBody, route } from '@/server/http';

export const POST = route(async (req: Request) => {
  const viewer = await requireSession();
  await undoPick(viewer, await parseBody(req, UndoPickBodySchema));
  return NextResponse.json({ message: 'Pick successfully reversed.' });
});
