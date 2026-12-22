// Which levels each player may go to today, and why not for the rest (R5). The roster menus
// and the builder's Your moves offer only the levels that pass. The trade page works the same
// out on the server (server/trades/accept-moves.ts). Draft placement will use it later.
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireSession } from '@/server/auth';
import { badRequest, route } from '@/server/http';
import { levelOptions } from '@/server/roster/eligibility';
import { eligibilityFactsFromPlayer } from '@/server/roster/stats';

const MAX_IDS = 100;

export const GET = route(async (req: Request) => {
  await requireSession();
  const ids = [...new Set((new URL(req.url).searchParams.get('ids') ?? '').split(',').filter(Boolean))];
  if (ids.length === 0) throw badRequest('Pass the player ids as ?ids=a,b.');
  if (ids.length > MAX_IDS) throw badRequest(`Ask for at most ${MAX_IDS} players at a time.`);

  const players = await prisma.player.findMany({
    where: { id: { in: ids } },
    select: { id: true, mlbId: true, birthdate: true, mlbRawData: true },
  });
  const now = new Date();
  const options = Object.fromEntries(players.map((p) => [p.id, levelOptions(eligibilityFactsFromPlayer(p), now)]));
  return NextResponse.json({ options });
});
