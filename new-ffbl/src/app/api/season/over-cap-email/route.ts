// Email the teams over the offseason cap now, without changing the phase: a warning before
// compliance, or a reminder after it.
import { NextResponse } from 'next/server';
import { requireCommish } from '@/server/auth';
import { route } from '@/server/http';
import { loadLeagueState } from '@/server/season/load';
import { emailOverCapTeams } from '@/server/season/over-cap-email';

export const POST = route(async () => {
  await requireCommish();
  const { phase } = await loadLeagueState();
  const emailed = await emailOverCapTeams(phase !== 'OFFSEASON');
  return NextResponse.json({ emailed });
});
