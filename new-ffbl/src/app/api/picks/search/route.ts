// GET /api/picks/search?q=1st+overall: picks for ⌘K. See server/draft/pick-search.
import { NextResponse } from 'next/server';
import { getViewer } from '@/server/auth';
import { searchPicks } from '@/server/draft/pick-search';
import { route } from '@/server/http';

export const GET = route(async (req: Request) => {
  const q = new URL(req.url).searchParams.get('q') ?? '';
  return NextResponse.json(await searchPicks(await getViewer(), q.slice(0, 100)));
});
