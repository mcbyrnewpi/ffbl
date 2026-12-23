// Place players with no level, several at once; any left on "Choose a level" stay unplaced
// (owner, 2026-12-23). Levels a player can't go to are listed disabled with the reason.
'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { MapPin } from 'lucide-react';
import Sheet from '@/components/trades/builder/Sheet';
import RosterImpactStrip from '@/components/trades/builder/RosterImpactStrip';
import type { ImpactRow } from '@/lib/trade-draft';
import type { UnplacedView } from '@/server/roster/placement';

type Level = 'MLB' | 'AAA' | 'AA' | 'A';
const LEVELS: Level[] = ['MLB', 'AAA', 'AA', 'A'];

export default function PlacePlayersSheet({ teamId, view }: { teamId: string; view: UnplacedView }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState<Record<string, Level>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const placements = Object.entries(chosen).map(([playerId, level]) => ({ playerId, level }));
  const rows: ImpactRow[] = LEVELS.map((level) => {
    const before = view.counts[level];
    const after = before + placements.filter((p) => p.level === level).length;
    const limit = view.limits[level];
    return { key: level, label: level, before, after, limit, over: view.limits.enforced && limit !== null ? Math.max(0, after - limit) : 0 };
  });

  const save = async () => {
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/teams/${teamId}/placements`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ placements }) });
    setBusy(false);
    if (!res.ok) {
      setError((await res.json().catch(() => null))?.error ?? 'Something went wrong. Try again.');
      return;
    }
    setOpen(false);
    setChosen({});
    router.refresh();
  };

  const n = placements.length;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex h-10 items-center gap-1.5 rounded-lg bg-blue-600 px-4 text-sm font-semibold text-white shadow-sm hover:bg-blue-700"
      >
        <MapPin size={16} aria-hidden="true" /> Place players
      </button>
      {open && (
        <Sheet
          title="Place players"
          onClose={() => setOpen(false)}
          footer={
            <div className="flex items-center justify-between gap-3">
              <p className="text-sm text-slate-600">{n === 0 ? 'Choose a level for anyone you want to place now.' : `${n} to place. The rest stay unplaced.`}</p>
              <button
                type="button"
                disabled={busy || n === 0}
                onClick={save}
                className="h-11 shrink-0 rounded-lg bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700 disabled:bg-slate-300"
              >
                {busy ? 'Placing…' : n > 0 ? `Place ${n}` : 'Place'}
              </button>
            </div>
          }
        >
          <div className="space-y-3 px-4 py-4">
            {!view.limits.enforced && <p className="text-sm text-slate-600">Roster limits are off. You&apos;ll need to be within them when the commissioner turns them back on.</p>}
            <RosterImpactStrip rows={rows} />
            <ul className="divide-y divide-slate-100">
              {view.players.map(({ row, options }) => {
                if (row.kind !== 'PLAYER') return null;
                const facts = [row.position, row.age !== null ? `Age ${row.age}` : null, row.rank ? `#${row.rank} prospect` : null].filter(Boolean).join(' · ');
                return (
                  <li key={row.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2.5">
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900">{row.name}</p>
                      {facts && <p className="text-xs text-slate-600">{facts}</p>}
                    </div>
                    <label className="shrink-0">
                      <span className="sr-only">Level for {row.name}</span>
                      <select
                        value={chosen[row.id] ?? ''}
                        onChange={(e) =>
                          setChosen((c) => {
                            const next = { ...c };
                            if (e.target.value) next[row.id] = e.target.value as Level;
                            else delete next[row.id];
                            return next;
                          })
                        }
                        className="h-10 w-48 max-w-full rounded-lg border border-slate-300 bg-white px-2 text-sm text-slate-900"
                      >
                        <option value="">Choose a level…</option>
                        {options.map((o) => (
                          <option key={o.level} value={o.level} disabled={!o.ok}>
                            {o.ok ? o.level : `${o.level}: ${o.reason}`}
                          </option>
                        ))}
                      </select>
                    </label>
                  </li>
                );
              })}
            </ul>
            {error && (
              <p role="alert" className="text-sm text-red-700">
                {error}
              </p>
            )}
          </div>
        </Sheet>
      )}
    </>
  );
}
