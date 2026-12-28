// One season's standings, a table per division, ranked. Shared by the dashboard widget and the
// Standings page.
import Link from 'next/link';

export type StandingRow = { id: string; teamId: string; teamName: string; division: string | null; rank: number; wins: number; losses: number; ties: number; pct: number | null };

const pctText = (pct: number | null) => pct?.toFixed(3).replace(/^0+/, '') || '.000';

export default function StandingsTables({ rows, year }: { rows: StandingRow[]; year: number }) {
  if (rows.length === 0) return <p className="p-8 text-center text-sm font-bold italic text-slate-500">No standings recorded for {year}.</p>;

  const divisions = new Map<string, StandingRow[]>();
  for (const row of [...rows].sort((a, b) => a.rank - b.rank)) {
    const division = row.division || 'Unassigned';
    divisions.set(division, [...(divisions.get(division) ?? []), row]);
  }

  return (
    <>
      {[...divisions.keys()].sort().map((division, i) => (
        <div key={division} className={i !== 0 ? 'border-t border-slate-200' : ''}>
          <h3 className="border-b border-slate-200 bg-slate-100/80 px-4 py-2 text-xs font-black uppercase tracking-widest text-slate-600">{division}</h3>
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-100 bg-white text-xs font-black uppercase tracking-widest text-slate-500">
                <th className="px-4 py-2">Franchise</th>
                <th className="px-2 py-2 text-center">W</th>
                <th className="px-2 py-2 text-center">L</th>
                <th className="px-2 py-2 text-center">T</th>
                <th className="px-4 py-2 text-right">PCT</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-50">
              {divisions.get(division)!.map((team) => (
                <tr key={team.id} className="transition-colors hover:bg-slate-50">
                  <td className="max-w-[140px] truncate px-4 py-2.5">
                    <Link href={`/teams/${team.teamId}`} className="font-bold text-slate-900 transition-colors hover:text-blue-600">
                      {team.teamName}
                    </Link>
                  </td>
                  <td className="px-2 py-2.5 text-center font-medium text-slate-600">{team.wins}</td>
                  <td className="px-2 py-2.5 text-center font-medium text-slate-600">{team.losses}</td>
                  <td className="px-2 py-2.5 text-center font-medium text-slate-600">{team.ties}</td>
                  <td className="px-4 py-2.5 text-right font-black text-slate-800">{pctText(team.pct)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
    </>
  );
}
