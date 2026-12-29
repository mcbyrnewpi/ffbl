// The Final view of a season: a podium for the top three, then each tier by finish
// (server/season/standings-view.ts). Every tier is named in words, never by colour alone.
import { Trophy } from 'lucide-react';
import { finalTiers, TIER_LABELS } from '@/server/season/standings-view';
import { recordText, TeamLink, type StandingRow } from './StandingsTables';

const PODIUM_LABEL = ['Champion', '2nd', '3rd'];

function Tier({ title, rows, lastId }: { title: string; rows: StandingRow[]; lastId: string | null }) {
  if (rows.length === 0) return null;
  const range = rows.length === 1 ? `${rows[0].finalRank}` : `${rows[0].finalRank}–${rows.at(-1)!.finalRank}`;
  return (
    <section className="border-t border-slate-200">
      <h3 className="bg-slate-100/80 px-4 py-2 text-xs font-black uppercase tracking-widest text-slate-600">
        {title} <span className="font-bold normal-case tracking-normal text-slate-500">({range})</span>
      </h3>
      <ol className="divide-y divide-slate-50">
        {rows.map((row) => (
          <li key={row.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
            <span className="w-6 font-black text-slate-500">{row.finalRank}</span>
            <span className="min-w-0 flex-1">
              <TeamLink row={row} />
              {row.id === lastId && (
                <span className="ml-2 whitespace-nowrap rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-xs font-bold text-amber-900">
                  <span aria-hidden>🚽 </span>
                  {TIER_LABELS.last}
                </span>
              )}
            </span>
            <span className="font-medium text-slate-500">{recordText(row)}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

export default function FinalStandings({ rows, sizes }: { rows: StandingRow[]; sizes: { playoffTeams: number; consolationTeams: number } }) {
  const tiers = finalTiers(rows, sizes);
  const lastId = tiers.last?.id ?? null;
  return (
    <>
      {tiers.podium.length > 0 && (
        <section aria-label={`${TIER_LABELS.playoffs}: top ${tiers.podium.length}`} className="grid gap-3 p-4 sm:grid-cols-3">
          {tiers.podium.map((row, i) => (
            <div key={row.id} className={`rounded-xl border p-4 ${i === 0 ? 'border-amber-300 bg-amber-50' : 'border-slate-200 bg-white'}`}>
              <p className="flex items-center gap-1.5 text-xs font-black uppercase tracking-widest text-slate-600">
                {i === 0 && <Trophy size={14} className="text-amber-600" aria-hidden />}
                {PODIUM_LABEL[i]}
              </p>
              <p className="mt-1 text-base">
                <TeamLink row={row} />
              </p>
              <p className="text-xs text-slate-500">Season {recordText(row)}</p>
            </div>
          ))}
        </section>
      )}
      <Tier title={TIER_LABELS.playoffs} rows={tiers.playoffs} lastId={lastId} />
      <Tier title={TIER_LABELS.consolation} rows={tiers.consolation} lastId={lastId} />
      <Tier title={TIER_LABELS.bottom} rows={tiers.bottom} lastId={lastId} />
    </>
  );
}
