// Email the teams over a level or list limit now, while limits are on: a reminder.
import { NextResponse } from 'next/server';
import { requireCommish } from '@/server/auth';
import { conflict, route } from '@/server/http';
import { loadLeagueState } from '@/server/season/load';
import { emailOverLimitTeams } from '@/server/season/team-email';

export const POST = route(async () => {
  await requireCommish();
  if (!(await loadLeagueState()).limitsEnforced) throw conflict('Roster limits are off, so no team is held to them.');
  return NextResponse.json({ emailed: await emailOverLimitTeams() });
});
