// Dock (POST) or restore (DELETE) a draft pick. Commissioner only; see server/draft/service.ts.
import { NextResponse } from 'next/server';
import { requireSession } from '@/server/auth';
import { ForfeitPickBodySchema } from '@/server/draft/schemas';
import { forfeitPick, restorePick } from '@/server/draft/service';
import { parseBody, route } from '@/server/http';

type Ctx = { params: Promise<{ pickId: string }> };

export const POST = route(async (req: Request, { params }: Ctx) => {
  const viewer = await requireSession();
  const { reason } = await parseBody(req, ForfeitPickBodySchema);
  await forfeitPick(viewer, { draftPickId: (await params).pickId, reason });
  return NextResponse.json({ message: 'Pick forfeited.' });
});

export const DELETE = route(async (_req: Request, { params }: Ctx) => {
  const viewer = await requireSession();
  await restorePick(viewer, { draftPickId: (await params).pickId });
  return NextResponse.json({ message: 'Pick restored.' });
});
