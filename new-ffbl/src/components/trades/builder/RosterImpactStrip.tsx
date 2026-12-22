// A team's roster after the trade, per level and list. Over-limit counts carry a warning icon
// (and say so to screen readers) as well as colour, and changes carry a +/- figure, so nothing
// relies on colour.
import { AlertTriangle } from 'lucide-react';
import type { ImpactRow } from '@/lib/trade-draft';

interface Props {
  rows: ImpactRow[];
  /** Only the counts that change or are over: for phones. */
  compact?: boolean;
}

export default function RosterImpactStrip({ rows, compact = false }: Props) {
  const shown = compact ? rows.filter((r) => r.after !== r.before || r.over > 0) : rows;
  if (shown.length === 0) return <p className="text-xs text-slate-500">No roster changes yet.</p>;

  return (
    <ul className="flex flex-wrap gap-1.5" aria-label="Roster after this trade">
      {shown.map((r) => {
        const delta = r.after - r.before;
        const tone = r.over > 0 ? 'border-amber-300 bg-amber-50 text-amber-900' : delta !== 0 ? 'border-blue-200 bg-blue-50 text-slate-900' : 'border-slate-200 bg-white text-slate-600';
        return (
          <li key={r.key} title={r.over > 0 ? `Over the ${r.label} limit by ${r.over}` : undefined} className={`flex items-center gap-1 rounded-lg border px-2 py-1 text-xs ${tone}`}>
            {r.over > 0 && <AlertTriangle size={12} aria-hidden="true" className="shrink-0" />}
            {r.over > 0 && <span className="sr-only">Over the limit by {r.over}:</span>}
            <span className="font-semibold">{r.label}</span>
            <span className="tabular-nums">
              {r.after}
              {r.limit !== null && <span className="text-slate-500">/{r.limit}</span>}
            </span>
            {delta !== 0 && <span className="tabular-nums font-medium">({delta > 0 ? `+${delta}` : delta})</span>}
          </li>
        );
      })}
    </ul>
  );
}
