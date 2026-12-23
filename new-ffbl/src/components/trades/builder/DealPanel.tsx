// The trade as it stands: each team in it, its roster after the trade, and what it receives.
import { X } from 'lucide-react';
import type { ImpactRow } from '@/lib/trade-draft';
import RosterImpactStrip from './RosterImpactStrip';
import LimitsOffNote from './LimitsOffNote';

export type DealTeam = {
  id: string;
  name: string;
  isViewer: boolean;
  impact: ImpactRow[];
  receives: { id: string; name: string; fromName: string }[];
};

interface Props {
  teams: DealTeam[];
  compact?: boolean;
  onRemoveTeam: (teamId: string) => void;
  onRemoveAsset: (assetId: string) => void;
  onBrowse?: (teamId: string) => void;
  /** The league isn't enforcing limits: say so once, above the teams. */
  limitsOff?: boolean;
}

export default function DealPanel({ teams, compact = false, onRemoveTeam, onRemoveAsset, onBrowse, limitsOff = false }: Props) {
  return (
    <div className="space-y-3">
      {limitsOff && <LimitsOffNote />}
      {teams.map((team) => (
        <section key={team.id} className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm" aria-label={`${team.name} in this trade`}>
          {/* A dark header like the trade page's team cards: each team reads as its own block. */}
          <div className="flex min-h-11 items-center justify-between gap-2 bg-slate-800 py-1 pl-3 pr-1 text-white">
            {/* "!": globals.css colours every heading slate-900 outside a CSS layer, which beats text-white. */}
            <h3 className="text-sm font-semibold !text-white">
              {team.name}
              {team.isViewer && <span className="ml-1.5 text-xs font-medium text-slate-300">(you)</span>}
            </h3>
            <div className="flex items-center gap-1">
              {onBrowse && (
                <button type="button" onClick={() => onBrowse(team.id)} className="h-10 rounded-lg px-2 text-xs font-medium text-blue-200 hover:bg-white/10">
                  Show roster
                </button>
              )}
              {!team.isViewer && (
                <button
                  type="button"
                  onClick={() => onRemoveTeam(team.id)}
                  aria-label={`Take ${team.name} out of the trade`}
                  className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-300 hover:bg-white/10 hover:text-white"
                >
                  <X size={16} aria-hidden="true" />
                </button>
              )}
            </div>
          </div>

          <div className="p-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Roster after this trade</p>
            <div className="mt-1">
              <RosterImpactStrip rows={team.impact} compact={compact} />
            </div>

            <p className="mt-3 text-xs font-semibold uppercase tracking-wide text-slate-500">Receives</p>
            {team.receives.length === 0 ? (
              <p className="mt-1 text-sm text-slate-500">Nothing yet. Tap + on a player or pick to add it.</p>
            ) : (
              <ul className="mt-1 divide-y divide-slate-100">
                {team.receives.map((a) => (
                  <li key={a.id} className="flex items-center justify-between gap-2 py-1.5">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium text-slate-900">{a.name}</div>
                      <div className="text-xs text-slate-500">from {a.fromName}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onRemoveAsset(a.id)}
                      aria-label={`Take ${a.name} out of the trade`}
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                    >
                      <X size={16} aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      ))}
    </div>
  );
}
