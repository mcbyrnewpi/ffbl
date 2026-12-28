// League standings for any season (step 5b.4). Defaults to last season's until this one starts
// (server/season/state.ts standingsYear).
import { prisma } from '@/lib/prisma';
import PageContainer from '@/components/layout/PageContainer';
import PageHeader from '@/components/layout/PageHeader';
import StandingsTables from '@/components/standings/StandingsTables';
import YearSelect from '@/components/season/YearSelect';
import { loadLeagueState } from '@/server/season/load';
import { chooseYear, yearOptions } from '@/server/season/years';

export const dynamic = 'force-dynamic';

export default async function StandingsPage({ searchParams }: { searchParams: Promise<{ season?: string }> }) {
  const { season } = await searchParams;
  const league = await loadLeagueState();
  const years = (await prisma.seasonStanding.groupBy({ by: ['year'], orderBy: { year: 'desc' } })).map((r) => r.year);
  const year = chooseYear(season, years, league.standingsYear);
  const rows = await prisma.seasonStanding.findMany({ where: { year }, orderBy: { regularSeasonRank: 'asc' } });

  return (
    <PageContainer>
      <PageHeader title="Standings" subtitle="Each season's standings, by division. Final is the finish after the playoffs." />
      <div className="mx-auto max-w-3xl space-y-4">
        <YearSelect label="Season" param="season" years={yearOptions(years, league.standingsYear)} value={year} />
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <StandingsTables rows={rows} year={year} showFinal />
        </div>
      </div>
    </PageContainer>
  );
}
