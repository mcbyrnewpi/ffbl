// Start compliance (commissioner only; see server/season/phase.ts), optionally emailing the teams
// over the cap. The email goes after the phase has changed, so it can't undo it.
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireSession } from '@/server/auth';
import { parseBody, route } from '@/server/http';
import { NO_EMAIL, emailOverCapTeams } from '@/server/season/team-email';
import { startCompliance } from '@/server/season/phase';

const Body = z.object({ emailOverCap: z.boolean().default(false) });

export const POST = route(async (req: Request) => {
  const viewer = await requireSession();
  const { emailOverCap } = await parseBody(req, Body);
  const report = await startCompliance(viewer);
  const email = emailOverCap ? await emailOverCapTeams(true) : NO_EMAIL;
  return NextResponse.json({ report, ...email });
});
