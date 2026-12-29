// A season's division names (commissioner only; rules in server/season/divisions.ts).
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireCommish } from '@/server/auth';
import { parseBody, route } from '@/server/http';
import { loadDivisions, saveDivisions } from '@/server/season/divisions-save';

const Body = z.object({
  year: z.coerce.number().int().min(2000).max(2100),
  divisions: z.array(z.object({ from: z.string().nullable(), name: z.string().max(200) })).max(20),
});

export const PUT = route(async (req: Request) => {
  const viewer = await requireCommish();
  const { year, divisions } = await parseBody(req, Body);
  await saveDivisions(viewer, { year, edits: divisions });
  return NextResponse.json(await loadDivisions(year));
});
