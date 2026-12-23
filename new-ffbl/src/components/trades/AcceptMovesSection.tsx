// The trade page's Your moves section: a team that still has to approve places the players
// coming to it and makes room, then approves here; a team a held trade waits on changes its
// moves and saves them. The same panel as the builder's review step, so proposing and
// accepting look and count the same. Approve stays off until the roster fits.
'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertTriangle } from 'lucide-react';
import YourMoves from './builder/YourMoves';
import { rosterImpact, startingMoves, yourMoves, type TradeDraft } from '@/lib/trade-draft';
import type { OwnChoice, Placement } from '@/lib/trade-moves';
import type { AcceptMoves } from '@/server/trades/accept-moves';

interface Props {
  tradeId: string;
  data: AcceptMoves;
  /** Why the viewer can't act (a co-manager, or past the deadline); null when they can. */
  blockedReason: string | null;
  /** Counter and Decline, shown beside Approve so every answer is in one place. */
  secondaryActions?: React.ReactNode;
}

export default function AcceptMovesSection({ tradeId, data, blockedReason, secondaryActions }: Props) {
  const router = useRouter();
  const { teamId, roster, incoming, options, settings, mode } = data;
  const [start] = useState(() => startingMoves({ roster, incomingIds: incoming.map((p) => p.id), options, initialMoves: data.initialMoves }));
  const [own, setOwn] = useState<Record<string, OwnChoice>>(start.own);
  const [placements, setPlacements] = useState<Record<string, Placement>>(start.placements);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const draft: TradeDraft = useMemo(() => ({ teamIds: [...new Set(data.assets.flatMap((a) => [a.fromTeamId, a.toTeamId]))], assets: data.assets }), [data.assets]);
  // rosterImpact and yourMoves find incoming players in any team's list, so they go in as their own.
  const rosters = useMemo(() => ({ [teamId]: roster, incoming }), [teamId, roster, incoming]);
  const outgoing = new Set(data.assets.filter((a) => a.kind === 'PLAYER' && a.fromTeamId === teamId).map((a) => a.id));
  const staying = roster.filter((p) => !outgoing.has(p.id));

  const { moves, missing } = yourMoves(draft, teamId, rosters, own, placements);
  const impact = rosterImpact(draft, teamId, rosters, settings, moves);
  const overFromTrade = useMemo(
    () =>
      rosterImpact(draft, teamId, rosters, settings)
        .rows.filter((r) => r.over > 0)
        .map((r) => r.key),
    [draft, teamId, rosters, settings],
  );
  const fits = missing.length === 0 && impact.overCount === 0;

  const submit = async () => {
    setSaving(true);
    setError(null);
    try {
      const anyMoves = moves.drops.length + moves.levelChanges.length + moves.statusChanges.length + moves.placements.length > 0;
      const res = await fetch(mode === 'approve' ? '/api/trades/approve' : '/api/trades/moves', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tradeId, correspondingMoves: anyMoves ? moves : null }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setError(body?.error ?? 'Something went wrong. Try again.');
        return;
      }
      alert(body?.executed ? 'Trade fully approved and processed!' : (body?.status ?? 'Saved.'));
      router.refresh();
    } catch {
      setError('Something went wrong. Check your connection and try again.');
    } finally {
      setSaving(false);
    }
  };

  const label = mode === 'approve' ? 'Approve trade' : 'Save moves';
  return (
    <div className="space-y-3">
      <YourMoves
        incoming={incoming}
        roster={staying}
        impact={impact.rows}
        overFromTrade={overFromTrade}
        own={own}
        placements={placements}
        missing={missing}
        options={options}
        checking={false}
        readOnly={Boolean(blockedReason) || saving}
        limitsOff={!settings.enforceRosterLimits}
        onOwn={(id, choice) =>
          setOwn((prev) => {
            const next = { ...prev };
            if (choice) next[id] = choice;
            else delete next[id];
            return next;
          })
        }
        onPlace={(id, level) => setPlacements((prev) => ({ ...prev, [id]: level }))}
      />
      {error && (
        <p role="alert" className="flex items-start gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-900">
          <AlertTriangle size={16} aria-hidden="true" className="mt-0.5 shrink-0" />
          <span>{error}</span>
        </p>
      )}
      <div className="flex flex-col gap-2 sm:flex-row">
        <button
          type="button"
          onClick={submit}
          disabled={!fits || saving || Boolean(blockedReason)}
          className="h-11 w-full rounded-lg bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-700 sm:flex-1"
        >
          {saving ? 'Saving…' : label}
        </button>
        {secondaryActions && <div className="flex gap-2">{secondaryActions}</div>}
      </div>
      {blockedReason ? (
        <p role="note" className="text-xs text-slate-600">
          {blockedReason}
        </p>
      ) : (
        !fits && <p className="text-xs text-slate-600">{label} turns on once your roster fits.</p>
      )}
    </div>
  );
}
