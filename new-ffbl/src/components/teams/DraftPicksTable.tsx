// A team's draft picks, each with what the viewer can do with it (see pickAction).
import Link from 'next/link';
import { ArrowRightLeft, CalendarOff } from 'lucide-react';
import TradeProposedBadge from '@/components/trades/TradeProposedBadge';
import { pickAction, pickLabel } from '@/lib/picks';

type PickRow = {
  id: string;
  year: number;
  round: number;
  originalOwnerId: string;
  currentOwnerId: string;
  playerId: string | null;
  originalOwner: { name: string } | null;
  isTradeLocked: boolean;
  pendingTradeId: string | null;
};

interface Props {
  picks: PickRow[];
  viewerTeamId: string | null;
  deadlinePassed: boolean;
}

function PickActionCell({ pick, viewerTeamId, deadlinePassed }: { pick: PickRow } & Omit<Props, 'picks'>) {
  switch (pickAction(pick, { viewerTeamId, deadlinePassed })) {
    case 'locked':
      return <TradeProposedBadge tradeId={pick.pendingTradeId} className="py-1.5 text-xs rounded-lg ml-auto w-fit" />;
    case 'closed':
      return (
        <div
          className="ml-auto w-fit flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 text-slate-400 text-xs font-bold rounded-lg border border-slate-200 shadow-sm whitespace-nowrap cursor-not-allowed"
          title="The trade deadline has passed"
        >
          <CalendarOff size={14} aria-hidden="true" /> Trade Closed
        </div>
      );
    case 'trade':
      return (
        <Link
          href={`/trades/build?addPick=${pick.id}`}
          className="ml-auto w-fit flex items-center gap-1.5 px-3 py-1.5 bg-blue-50 text-blue-600 hover:bg-blue-600 hover:text-white text-xs font-bold rounded-lg transition-colors border border-blue-100 shadow-sm whitespace-nowrap"
        >
          <ArrowRightLeft size={14} aria-hidden="true" /> Trade
        </Link>
      );
    default:
      return pick.playerId ? <span className="text-xs font-bold text-slate-400">Used</span> : null;
  }
}

export default function DraftPicksTable({ picks, viewerTeamId, deadlinePassed }: Props) {
  return (
    <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">

      <div className="bg-slate-50 px-4 md:px-6 py-4 border-b border-slate-200 flex justify-between items-center">
        <h2 className="text-slate-900 font-black tracking-widest text-sm md:text-base uppercase">Draft Picks</h2>
        <span className="bg-white border border-slate-200 text-slate-700 text-xs px-2.5 py-1 rounded-md font-black shadow-sm">
          {picks.length}
        </span>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead className="bg-white border-b border-slate-200 text-[10px] uppercase text-slate-400 font-bold tracking-widest">
            <tr>
              <th className="px-4 md:px-6 py-3 md:py-4">Pick</th>
              <th className="px-4 md:px-6 py-3 md:py-4 text-right"><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 bg-white">
            {picks.map((pick) => (
              <tr key={pick.id} className="hover:bg-slate-50 transition-colors">
                <td className="px-4 md:px-6 py-3 md:py-4 font-black text-slate-900">
                  {pickLabel(pick, pick.originalOwner?.name)}
                </td>
                <td className="px-4 md:px-6 py-3 md:py-4 text-right">
                  <PickActionCell pick={pick} viewerTeamId={viewerTeamId} deadlinePassed={deadlinePassed} />
                </td>
              </tr>
            ))}
            {picks.length === 0 && (
              <tr>
                <td colSpan={2} className="px-6 py-8 text-center text-slate-400 italic">
                  No draft picks found for this team.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
