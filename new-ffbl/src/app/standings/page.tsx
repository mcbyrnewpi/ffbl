// League standings for any season (step 5b.4), as one league table, by division, or (once every
// team has a final rank) the final finish in tiers (server/season/standings-view.ts). Defaults to
// last season's until this one starts (server/season/state.ts standingsYear).
import { prisma } from '@/lib/prisma';
import PageContainer from '@/components/layout/PageContainer';
import PageHeader from '@/components/layout/PageHeader';
import FinalStandings from '@/components/standings/FinalStandings';
import DivisionTables, { LeagueTable } from '@/components/standings/StandingsTables';
import ViewSwitch from '@/components/standings/ViewSwitch';
import YearSelect from '@/components/season/YearSelect';
import { loadDivisions } from '@/server/season/divisions-save';
import { loadLeagueState } from '@/server/season/load';
import { hasFinal, standingsView, type StandingsView } from '@/server/season/standings-view';
import { chooseYear, yearOptions } from '@/server/season/years';

export const dynamic = 'force-dynamic';

export default async function StandingsPage({ searchParams }: { searchParams: Promise<{ season?: string; view?: string }> }) {
  const { season, view: requested } = await searchParams;
  const league = await loadLeagueState();
  const years = (await prisma.seasonStanding.groupBy({ by: ['year'], orderBy: { year: 'desc' } })).map((r) => r.year);
  const year = chooseYear(season, years, league.standingsYear);
  const [rows, divisions, settings] = await Promise.all([
    prisma.seasonStanding.findMany({ where: { year }, orderBy: { regularSeasonRank: 'asc' } }),
    loadDivisions(year),
    prisma.leagueSettings.findUnique({ where: { id: 1 }, select: { playoffTeams: true, consolationTeams: true } }),
  ]);
  const finalReady = hasFinal(rows);
  const view = standingsView(requested, finalReady);
  const views: StandingsView[] = finalReady ? ['league', 'division', 'final'] : ['league', 'division'];

  return (
    <PageContainer>
      <PageHeader title="Standings" subtitle="Each season's standings: the whole league, by division, and the final finish once the playoffs are done." />
      <div className="mx-auto max-w-3xl space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <YearSelect label="Season" param="season" years={yearOptions(years, league.standingsYear)} value={year} />
          {rows.length > 0 && <ViewSwitch year={year} view={view} views={views} />}
        </div>
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          {view === 'final' ? (
            <FinalStandings rows={rows} sizes={{ playoffTeams: settings?.playoffTeams ?? 6, consolationTeams: settings?.consolationTeams ?? 6 }} />
          ) : view === 'division' ? (
            <DivisionTables rows={rows} year={year} order={divisions.names} />
          ) : (
            <LeagueTable rows={rows} year={year} />
          )}
        </div>
      </div>
    </PageContainer>
  );
}
