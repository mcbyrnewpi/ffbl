// League / Division / Final for the Standings page. Links, so a view can be shared and Back works.
import Link from 'next/link';
import type { StandingsView } from '@/server/season/standings-view';

const LABELS: Record<StandingsView, string> = { league: 'League', division: 'Division', final: 'Final' };

export default function ViewSwitch({ year, view, views }: { year: number; view: StandingsView; views: StandingsView[] }) {
  return (
    <nav aria-label="Standings view" className="inline-flex rounded-lg border border-slate-300 bg-white p-0.5 shadow-sm">
      {views.map((v) => (
        <Link
          key={v}
          href={`/standings?season=${year}${v === 'league' ? '' : `&view=${v}`}`}
          aria-current={v === view ? 'page' : undefined}
          className={`flex min-h-10 items-center rounded-md px-4 text-sm font-bold ${v === view ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'}`}
        >
          {LABELS[v]}
        </Link>
      ))}
    </nav>
  );
}
