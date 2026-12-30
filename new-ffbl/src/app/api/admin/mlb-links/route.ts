// The Commish Center's MLB links card (PLAN 6.4), commissioner only. See server/mlb/id-sync.ts.
//   GET: players still unlinked, and links flagged as wrong.
//   POST: run the bulk matcher.
//   PATCH { playerId }: keep a flagged link; later runs leave it alone.
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireCommish } from '@/server/auth';
import { HttpError, notFound, parseBody, route } from '@/server/http';
import { MlbUnavailable } from '@/server/mlb/client';
import { keepLink, loadLinkReview, matchMlbIds } from '@/server/mlb/id-sync';

// 72 list requests a season at a time, then the new links' profiles: well under a minute, but
// allow the same 5 minutes as the player sync.
export const maxDuration = 300;

export const GET = route(async () => {
  await requireCommish();
  return NextResponse.json({ rows: await loadLinkReview() });
});

export const POST = route(async () => {
  await requireCommish();
  try {
    const r = await matchMlbIds();
    const one = (n: number, single: string, plural: string) => `${n} ${n === 1 ? single : plural}`;
    const parts = [
      `Linked ${r.linked} of ${one(r.checked, 'unlinked player', 'unlinked players')}`,
      r.toReview && one(r.toReview, 'needs a look', 'need a look'),
      r.mismatched && one(r.mismatched, 'existing link looks wrong', 'existing links look wrong'),
    ].filter(Boolean);
    const note = r.profilesMissed ? ` ${one(r.profilesMissed, 'new link has', 'new links have')} no MLB profile yet; Sync Players fills it in.` : '';
    return NextResponse.json({ ...r, message: `${parts.join(', ')}.${note}` });
  } catch (err) {
    if (err instanceof MlbUnavailable) throw new HttpError(502, 'MLB_UNAVAILABLE', "Couldn't reach MLB. Nothing was changed; try again in a few minutes.");
    throw err;
  }
});

const KeepBody = z.object({ playerId: z.string().min(1) });

export const PATCH = route(async (req: Request) => {
  await requireCommish();
  const { playerId } = await parseBody(req, KeepBody);
  if (!(await keepLink(playerId))) throw notFound('That link is no longer flagged.');
  return NextResponse.json({ kept: true });
});
