// Start the season (commissioner only; see server/season/phase.ts), optionally emailing the teams
// over a limit if it turned limits on. The email goes after the move, so it can't undo it.
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireSession } from '@/server/auth';
import { parseBody, route } from '@/server/http';
import { startSeason } from '@/server/season/phase';
import { NO_EMAIL, emailOverLimitTeams } from '@/server/season/team-email';

const Body = z.object({ turnLimitsOn: z.boolean(), emailOverLimit: z.boolean().default(false) });

export const POST = route(async (req: Request) => {
  const viewer = await requireSession();
  const { turnLimitsOn, emailOverLimit } = await parseBody(req, Body);
  const overLimit = await startSeason(viewer, { turnLimitsOn });
  const email = turnLimitsOn && emailOverLimit && overLimit.length > 0 ? await emailOverLimitTeams() : NO_EMAIL;
  return NextResponse.json({ overLimit, ...email });
});
