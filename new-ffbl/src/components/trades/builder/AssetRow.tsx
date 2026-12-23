// One player or pick in the asset list: a dense line with what a manager checks before
// offering (position, level, age, rank, ETA, a stat line). The + button adds it; once it's in
// the trade the row says where it's going and offers to take it out. An asset another live
// trade holds shows "In trade" instead, linked to that trade when the viewer may open it.
import { Fragment, type ReactNode } from 'react';
import { Check, Plus, X } from 'lucide-react';
import TradeProposedBadge from '../TradeProposedBadge';

type Lock = { isTradeLocked?: boolean; pendingTradeId?: string | null };
export type AssetRowData =
  | ({
      kind: 'PLAYER';
      id: string;
      name: string;
      position: string | null;
      level: string | null;
      status: string;
      age: number | null;
      /** One season stat line; null with no MLB season. */
      line: string | null;
      /** MLB Pipeline top 100 rank and ETA. */
      rank: number | null;
      eta: string | null;
    } & Lock)
  | ({ kind: 'PICK'; id: string; name: string; detail: string } & Lock);

interface Props {
  asset: AssetRowData;
  /** The team it's going to, when it's already in the trade. */
  goingTo?: string | null;
  /** Read-only rows (the review step) leave these out and show where the asset comes from. */
  onAdd?: () => void;
  onRemove?: () => void;
  from?: string;
}

const LEVEL_STYLE: Record<string, string> = {
  MLB: 'bg-blue-50 text-blue-800 border-blue-200',
  AAA: 'bg-orange-50 text-orange-800 border-orange-200',
  AA: 'bg-sky-50 text-sky-800 border-sky-200',
  A: 'bg-emerald-50 text-emerald-800 border-emerald-200',
};
const STATUS_LABEL: Record<string, string> = { IL: 'IL', IL_60: '60-day IL', NA: 'NA', SUSPENDED: 'Suspended', RETIRED: 'Retired' };

/** Position, then level and list badges together, then age and ETA: whichever exist. */
function playerFacts(asset: Extract<AssetRowData, { kind: 'PLAYER' }>): ReactNode[] {
  const badges = (
    <>
      {asset.level && <span className={`rounded border px-1 font-semibold ${LEVEL_STYLE[asset.level] ?? ''}`}>{asset.level}</span>}
      {STATUS_LABEL[asset.status] && <span className="rounded border border-red-200 bg-red-50 px-1 font-semibold text-red-800">{STATUS_LABEL[asset.status]}</span>}
    </>
  );
  return [
    asset.position && <span className="font-medium">{asset.position}</span>,
    (asset.level || STATUS_LABEL[asset.status]) && <span className="flex items-center gap-1">{badges}</span>,
    asset.age !== null && <span>Age {asset.age}</span>,
    asset.eta && <span>ETA {asset.eta}</span>,
  ].filter(Boolean);
}

export default function AssetRow({ asset, goingTo, onAdd, onRemove, from }: Props) {
  const inTrade = Boolean(goingTo);
  const readOnly = !onAdd && !onRemove;

  return (
    <li className={`flex items-center gap-3 px-3 py-2.5 ${inTrade && !readOnly ? 'bg-blue-50/60' : ''}`}>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2">
          <span className="truncate text-sm font-semibold text-slate-900">{asset.name}</span>
          {asset.kind === 'PLAYER' && asset.rank !== null && (
            <span className="shrink-0 text-xs font-semibold text-violet-700" title={`MLB Pipeline top 100: #${asset.rank}`}>
              #{asset.rank}
              <span className="sr-only"> on the MLB Pipeline top 100</span>
            </span>
          )}
        </div>
        {asset.kind === 'PLAYER' ? (
          <>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-slate-600">
              {/* A dot only between parts that are there: draftees have no level, some players no position. */}
              {playerFacts(asset).map((part, i) => (
                <Fragment key={i}>
                  {i > 0 && <span aria-hidden="true">·</span>}
                  {part}
                </Fragment>
              ))}
            </div>
            {asset.line && <div className="mt-0.5 truncate text-xs tabular-nums text-slate-500">{asset.line}</div>}
          </>
        ) : (
          <div className="mt-0.5 text-xs text-slate-600">{asset.detail}</div>
        )}
        {inTrade && !readOnly && (
          <div className="mt-1 flex items-center gap-1 text-xs font-medium text-blue-800">
            <Check size={12} aria-hidden="true" /> In this trade, to {goingTo}
          </div>
        )}
      </div>

      {readOnly ? (
        from && <span className="shrink-0 text-right text-xs text-slate-500">from {from}</span>
      ) : asset.isTradeLocked && !inTrade ? (
        <TradeProposedBadge tradeId={asset.pendingTradeId} className="h-10 shrink-0 rounded-lg text-xs" />
      ) : inTrade ? (
        <button
          type="button"
          onClick={onRemove}
          aria-label={`Take ${asset.name} out of the trade`}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:text-slate-900"
        >
          <X size={18} aria-hidden="true" />
        </button>
      ) : (
        <button
          type="button"
          onClick={onAdd}
          aria-label={`Add ${asset.name} to the trade`}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-blue-200 bg-white text-blue-700 hover:bg-blue-600 hover:text-white"
        >
          <Plus size={18} aria-hidden="true" />
        </button>
      )}
    </li>
  );
}
