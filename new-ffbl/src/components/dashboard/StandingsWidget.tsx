// src/components/dashboard/StandingsWidget.tsx
import { prisma } from '@/lib/prisma';
import Link from 'next/link';
import DivisionTables from '@/components/standings/StandingsTables';
import { loadDivisions } from '@/server/season/divisions-save';
import { loadLeagueState } from '@/server/season/load';

export default async function StandingsWidget() {
  // Last season's standings until this one starts (server/season/state.ts).
  const year = (await loadLeagueState()).standingsYear;

  const standingsData = await prisma.seasonStanding.findMany({
    where: { year },
    orderBy: { regularSeasonRank: 'asc' }, 
  });

  return (
    <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden flex flex-col h-full">
      <div className="px-6 py-4 bg-slate-50 border-b border-slate-100 flex items-center justify-between">
        <h2 className="font-black text-slate-900 uppercase tracking-tight">{year} Standings</h2>
        <Link href={`/standings?season=${year}`} className="flex h-10 items-center text-sm font-semibold text-blue-700 hover:underline">
          Full standings
        </Link>
      </div>
      <DivisionTables rows={standingsData} year={year} order={(await loadDivisions(year)).names} />
    </div>
  );
}
