// One season's standings as tables: the whole league by season rank, or each division by place
// (server/season/standings-view.ts). The dashboard widget uses the division tables; the Standings
// page offers both, plus the Final view (FinalStandings.tsx).
import Link from 'next/link';
import { divisionView, leagueView } from '@/server/season/standings-view';

export type StandingRow = {
  id: string;
  teamId: string;
  teamName: string;
  division: string | null;
  regularSeasonRank: number;
  finalRank: number | null;
  wins: number;
  losses: number;
  ties: number;
  pct: number | null;
  isPlayoffTeam: boolean;
};

export const pctText = (pct: number | null) => pct?.toFixed(3).replace(/^0+/, '') || '.000';
export const recordText = (r: Pick<StandingRow, 'wins' | 'losses' | 'ties'>) => `${r.wins}-${r.losses}-${r.ties}`;

export function TeamLink({ row }: { row: Pick<StandingRow, 'teamId' | 'teamName'> }) {
  return (
    <Link href={`/teams/${row.teamId}`} className="font-bold text-slate-900 transition-colors hover:text-blue-600">
      {row.teamName}
    </Link>
  );
}

export function PlayoffTag() {
  return <span className="whitespace-nowrap rounded-full border border-blue-200 bg-blue-50 px-1.5 text-xs font-bold text-blue-800">Playoffs</span>;
}

const Empty = ({ year }: { year: number }) => <p className="p-8 text-center text-sm font-bold italic text-slate-500">No standings recorded for {year}.</p>;

function Table({ items, showDivision }: { items: { place: number; row: StandingRow }[]; showDivision: boolean }) {
  return (
    <table className="w-full text-left text-sm">
      <thead>
        <tr className="border-b border-slate-100 bg-white text-xs font-black uppercase tracking-widest text-slate-500">
          <th scope="col" className="w-10 py-2 pl-4 pr-1">
            <abbr title="Rank" className="no-underline">
              #
            </abbr>
          </th>
          <th scope="col" className="px-2 py-2">
            Franchise
          </th>
          <th scope="col" className="px-2 py-2 text-center">
            W
          </th>
          <th scope="col" className="px-2 py-2 text-center">
            L
          </th>
          <th scope="col" className="px-2 py-2 text-center">
            T
          </th>
          <th scope="col" className="px-4 py-2 text-right">
            PCT
          </th>
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-50">
        {items.map(({ place, row }) => (
          <tr key={row.id} className="transition-colors hover:bg-slate-50">
            <td className="py-2.5 pl-4 pr-1 font-black text-slate-500">{place}</td>
            <td className="px-2 py-2.5">
              <TeamLink row={row} />
              {(row.isPlayoffTeam || (showDivision && row.division)) && (
                <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                  {row.isPlayoffTeam && <PlayoffTag />}
                  {showDivision && row.division}
                </p>
              )}
            </td>
            <td className="px-2 py-2.5 text-center font-medium text-slate-600">{row.wins}</td>
            <td className="px-2 py-2.5 text-center font-medium text-slate-600">{row.losses}</td>
            <td className="px-2 py-2.5 text-center font-medium text-slate-600">{row.ties}</td>
            <td className="px-4 py-2.5 text-right font-black text-slate-800">{pctText(row.pct)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Every team, ranked by season rank. */
export function LeagueTable({ rows, year }: { rows: StandingRow[]; year: number }) {
  if (rows.length === 0) return <Empty year={year} />;
  return <Table items={leagueView(rows).map((row) => ({ place: row.regularSeasonRank, row }))} showDivision />;
}

/** A table per division, each team numbered by its place in the division. */
export default function DivisionTables({ rows, year, order = [] }: { rows: StandingRow[]; year: number; order?: string[] }) {
  if (rows.length === 0) return <Empty year={year} />;
  return (
    <>
      {divisionView(rows, order).map(({ division, rows: items }, i) => (
        <div key={division} className={i !== 0 ? 'border-t border-slate-200' : ''}>
          <h3 className="border-b border-slate-200 bg-slate-100/80 px-4 py-2 text-xs font-black uppercase tracking-widest text-slate-600">{division}</h3>
          <Table items={items} showDivision={false} />
        </div>
      ))}
    </>
  );
}
