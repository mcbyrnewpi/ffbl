// End the season and roll to next year's offseason (commissioner only; see server/season/phase.ts).
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireSession } from '@/server/auth';
import { parseBody, route } from '@/server/http';
import { endSeason } from '@/server/season/phase';

const Body = z.object({ turnLimitsOff: z.boolean() });

export const POST = route(async (req: Request) => {
  const viewer = await requireSession();
  const { turnLimitsOff } = await parseBody(req, Body);
  await endSeason(viewer, { turnLimitsOff });
  return NextResponse.json({ ok: true });
});
