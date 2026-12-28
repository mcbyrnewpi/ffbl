// The League status panel's data: where the league is, every team against the offseason cap, and
// the teams over a level or list limit.
import { NextResponse } from 'next/server';
import { requireCommish } from '@/server/auth';
import { route } from '@/server/http';
import { loadLeagueState } from '@/server/season/load';
import { loadOverLimitTeams } from '@/server/season/limits';
import { loadComplianceReport } from '@/server/season/phase';

export const GET = route(async () => {
  await requireCommish();
  const [state, report, overLimit] = await Promise.all([loadLeagueState(), loadComplianceReport(), loadOverLimitTeams()]);
  return NextResponse.json({ state, report, overLimit });
});
