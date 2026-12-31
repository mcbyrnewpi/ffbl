// What each team gets in a trade: one card per team, rows drawn like the builder's review step
// (AssetRow), so a trade reads the same when it's built and when it's answered. Rows come from
// server/trades/summary-rows.
import AssetRow, { type AssetRowData } from './builder/AssetRow';

export type SummaryTeam = {
  id: string;
  name: string;
  isViewer: boolean;
  receives: { row: AssetRowData; from: string }[];
};

/** `completed`: the trade went through, so it reads as what each team got. "From" only helps with 3+ teams. */
export default function TradeSummary({ teams, completed = false }: { teams: SummaryTeam[]; completed?: boolean }) {
  return (
    <section aria-labelledby="trade-summary">
      <h2 id="trade-summary" className="mb-3 text-lg font-semibold text-slate-900">
        {completed ? 'What each team got' : 'Trade summary by team'}
      </h2>
      <div className={`grid gap-4 ${teams.length > 2 ? 'md:grid-cols-2 lg:grid-cols-3' : 'md:grid-cols-2'}`}>
        {teams.map((t) => (
          <section key={t.id} aria-labelledby={`receives-${t.id}`} className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
            <div className="bg-slate-800 px-4 py-3">
              {/* "!": globals.css colours every heading slate-900 outside a CSS layer, which beats text-white. */}
              <h3 id={`receives-${t.id}`} className="text-sm font-semibold !text-white">
                {t.name} {completed ? 'got' : 'receives'} {t.isViewer && <span className="font-normal text-slate-300">(you)</span>}
              </h3>
            </div>
            {t.receives.length ? (
              <ul className="divide-y divide-slate-100 px-1">
                {t.receives.map((r) => (
                  <AssetRow key={r.row.id} asset={r.row} from={teams.length > 2 ? r.from : undefined} />
                ))}
              </ul>
            ) : (
              <p className="px-4 py-3 text-sm text-slate-500">Nothing</p>
            )}
          </section>
        ))}
      </div>
    </section>
  );
}
