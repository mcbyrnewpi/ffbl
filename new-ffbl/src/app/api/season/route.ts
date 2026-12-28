// The League status panel's data: where the league is, and every team against the offseason cap.
import { NextResponse } from 'next/server';
import { requireCommish } from '@/server/auth';
import { route } from '@/server/http';
import { loadLeagueState } from '@/server/season/load';
import { loadComplianceReport } from '@/server/season/phase';

export const GET = route(async () => {
  await requireCommish();
  const [state, report] = await Promise.all([loadLeagueState(), loadComplianceReport()]);
  return NextResponse.json({ state, report });
});
