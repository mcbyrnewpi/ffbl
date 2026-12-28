// The League status panel's data: where the league is, every team against the offseason cap, and
// the teams over a level or list limit, with the checklist for the next phase move.
import { NextResponse } from 'next/server';
import { requireCommish } from '@/server/auth';
import { route } from '@/server/http';
import { loadLeagueState } from '@/server/season/load';
import { loadOverLimitTeams } from '@/server/season/limits';
import { endSeasonChecklist, loadComplianceReport, startSeasonChecklist } from '@/server/season/phase';

export const GET = route(async () => {
  await requireCommish();
  const [state, report, overLimit] = await Promise.all([loadLeagueState(), loadComplianceReport(), loadOverLimitTeams()]);
  // The checklist for the next move: Start season after compliance, End season during the season.
  const startChecklist = state.phase === 'POST_COMPLIANCE' ? await startSeasonChecklist() : null;
  const endChecklist = state.phase === 'REGULAR_SEASON' ? await endSeasonChecklist() : null;
  return NextResponse.json({ state, report, overLimit, startChecklist, endChecklist });
});
