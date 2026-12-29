// Turn roster limits on or off (commissioner only; see server/season/limits.ts), optionally
// emailing the teams over a limit when turning them on. The email goes after the switch has
// changed, so it can't undo it.
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireSession } from '@/server/auth';
import { parseBody, route } from '@/server/http';
import { setLimitsEnforced } from '@/server/season/limits';
import { NO_EMAIL, emailOverLimitTeams } from '@/server/season/team-email';

const Body = z.object({ enforce: z.boolean(), emailOverLimit: z.boolean().default(false) });

export const POST = route(async (req: Request) => {
  const viewer = await requireSession();
  const { enforce, emailOverLimit } = await parseBody(req, Body);
  const overLimit = await setLimitsEnforced(viewer, enforce);
  const email = enforce && emailOverLimit ? await emailOverLimitTeams() : NO_EMAIL;
  return NextResponse.json({ overLimit, ...email });
});
