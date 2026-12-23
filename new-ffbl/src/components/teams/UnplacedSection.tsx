// "Drafted, not placed" (PLAN R6): a team's active players with no level, visible to everyone.
// Drafted players join with no level and are placed after the draft; legacy strays show here
// too. The team's managers and the commissioner get Place players.
import AssetRow from '@/components/trades/builder/AssetRow';
import type { UnplacedView } from '@/server/roster/placement';
import PlacePlayersSheet from './PlacePlayersSheet';

interface Props {
  teamId: string;
  view: UnplacedView;
  canPlace: boolean;
}

export default function UnplacedSection({ teamId, view, canPlace }: Props) {
  if (view.players.length === 0) return null;
  return (
    <section aria-labelledby="unplaced-heading" className="mb-6 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-4 py-3">
        <div>
          <h2 id="unplaced-heading" className="text-base font-semibold text-slate-900">
            Drafted, not placed <span className="font-normal text-slate-600">({view.players.length})</span>
          </h2>
          <p className="text-sm text-slate-600">They don&apos;t count toward any level until they&apos;re placed.</p>
        </div>
        {canPlace && <PlacePlayersSheet teamId={teamId} view={view} />}
      </div>
      <ul className="divide-y divide-slate-100">
        {view.players.map(({ row }) => (
          <AssetRow key={row.id} asset={row} />
        ))}
      </ul>
    </section>
  );
}
