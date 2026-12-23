// Your corresponding moves, on the builder's review step and on the trade page when you accept:
// where each incoming player plays, and what you do to make room. Your roster is grouped by
// level, with the levels you'd be over first and marked, so the players you need are easy to
// find. Counts update as you choose. Each team makes its own moves.
//
// Only the levels each player is eligible for are offered (`legalLevels`, from
// /api/players/level-options: the rules the server enforces). If they fail to load, every
// level is offered and the server still refuses an ineligible one.
'use client';

import { useState } from 'react';
import { AlertTriangle, Check, ChevronDown } from 'lucide-react';
import type { ImpactRow } from '@/lib/trade-draft';
import type { OwnChoice, Placement } from '@/lib/trade-moves';
import { legalLevels } from '@/lib/roster-menu';
import type { LevelOption } from '@/server/roster/eligibility';
import type { BuilderPlayer } from '@/server/trades/builder-data';
import RosterImpactStrip from './RosterImpactStrip';
import LimitsOffNote from './LimitsOffNote';
import TradeProposedBadge from '../TradeProposedBadge';

const GROUPS: { key: ImpactRow['key']; label: string; has: (p: BuilderPlayer) => boolean }[] = [
  { key: 'MLB', label: 'MLB', has: (p) => p.status === 'ACTIVE' && p.level === 'MLB' },
  { key: 'AAA', label: 'AAA', has: (p) => p.status === 'ACTIVE' && p.level === 'AAA' },
  { key: 'AA', label: 'AA', has: (p) => p.status === 'ACTIVE' && p.level === 'AA' },
  { key: 'A', label: 'A', has: (p) => p.status === 'ACTIVE' && p.level === 'A' },
  { key: 'IL', label: 'IL', has: (p) => p.status === 'IL' },
  { key: 'IL_60', label: '60-day IL', has: (p) => p.status === 'IL_60' },
  { key: 'NA', label: 'NA', has: (p) => p.status === 'NA' },
];
const ON_LIST: Record<string, string> = { IL: 'IL', IL_60: '60-day IL', NA: 'NA', SUSPENDED: 'suspended', RETIRED: 'retired' };

interface Props {
  incoming: BuilderPlayer[];
  /** Your players staying after the trade. */
  roster: BuilderPlayer[];
  /** Your counts after the trade and these moves. */
  impact: ImpactRow[];
  /** Levels over their limit from the trade alone: these groups come first. */
  overFromTrade: ImpactRow['key'][];
  own: Record<string, OwnChoice>;
  placements: Record<string, Placement>;
  missing: string[];
  /** Each player's level options; null if they failed to load (every level is offered then). */
  options: Record<string, LevelOption[]> | null;
  /** The options are still loading: the level menus wait for them. */
  checking: boolean;
  /** Show the moves without letting them change (a co-manager can't respond to trades). */
  readOnly?: boolean;
  onOwn: (playerId: string, choice: OwnChoice) => void;
  onPlace: (playerId: string, level: Placement) => void;
  /** The league isn't enforcing limits: counts show, with a note instead of warnings. */
  limitsOff?: boolean;
}

export default function YourMoves({ incoming, roster, impact, overFromTrade, own, placements, missing, options, checking, readOnly = false, limitsOff = false, onOwn, onPlace }: Props) {
  const levelsFor = (id: string) => legalLevels(options?.[id]);
  // Fixed when the step opens, so groups don't jump around as you fix them.
  const [order] = useState(() => [...GROUPS].sort((a, b) => Number(overFromTrade.includes(b.key)) - Number(overFromTrade.includes(a.key))));
  // Every level starts closed; the over-limit ones are marked, so it's one tap to the one that matters.
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const row = (key: ImpactRow['key']) => impact.find((r) => r.key === key);
  // A level's count after the trade and your moves so far, e.g. " · 25/25". Shown rather than
  // blocking a full level: you can still choose it and make room there.
  const count = (level: string) => {
    const r = row(level as ImpactRow['key']);
    return r ? ` · ${r.after}${r.limit !== null ? `/${r.limit}` : ''}` : '';
  };
  const over = impact.filter((r) => r.over > 0);
  const ready = missing.length === 0 && over.length === 0;
  // Two steps when players are coming in: place them first, since where they play decides
  // where you need room (owner, 2026-12-23: it wasn't clear what to do first).
  const placed = missing.length === 0;
  const stepped = incoming.length > 0;

  return (
    <section aria-labelledby="your-moves" className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="border-b border-slate-200 bg-slate-50 px-4 py-3">
        <h3 id="your-moves" className="text-sm font-semibold text-slate-900">
          Your moves
        </h3>
        <p className="mt-0.5 text-xs text-slate-600">Choose where incoming players play, and make room if you&apos;d be over. Each team makes its own moves.</p>
      </div>

      <div className="space-y-4 px-4 py-3">
        <div>
          {limitsOff && <LimitsOffNote className="mb-2" />}
          <RosterImpactStrip rows={impact} />
          {checking && <p className="mt-2 text-xs text-slate-600">Checking which levels each player can play at…</p>}
          <p role="status" className={`mt-2 flex items-start gap-1 text-sm ${ready ? 'text-slate-800' : 'text-amber-900'}`}>
            {ready ? <Check size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-blue-700" /> : <AlertTriangle size={16} aria-hidden="true" className="mt-0.5 shrink-0" />}
            <span>
              {ready
                ? 'Your roster fits.'
                : [
                    missing.length > 0 && `Choose a level for ${missing.length} incoming player${missing.length === 1 ? '' : 's'}.`,
                    over.length > 0 && `Still over at ${over.map((r) => `${r.label} by ${r.over}`).join(', ')}.`,
                  ]
                    .filter(Boolean)
                    .join(' ')}
            </span>
          </p>
        </div>

        {stepped && (
          <div className={`rounded-lg border p-3 ${placed ? 'border-slate-200' : 'border-blue-300 bg-blue-50/60'}`}>
            <StepHeading n={1} done={placed} title={incoming.length === 1 ? `Place ${incoming[0].name}` : 'Place incoming players'}>
              {!incoming.some((p) => p.status === 'ACTIVE')
                ? 'Nothing to choose: they arrive on their lists.'
                : placed
                  ? 'Done. You can still change it.'
                  : 'Choose the level each player coming in plays at.'}
            </StepHeading>
            <ul className="mt-1 divide-y divide-slate-100">
              {incoming.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2">
                  <PlayerText p={p} />
                  {p.status === 'ACTIVE' ? (
                    <label className="shrink-0">
                      <span className="sr-only">Where {p.name} plays</span>
                      <select
                        disabled={checking || readOnly}
                        value={placements[p.id] ?? ''}
                        onChange={(e) => onPlace(p.id, e.target.value as Placement)}
                        className={`h-10 w-48 max-w-full rounded-lg border px-2 text-sm disabled:opacity-60 ${placements[p.id] ? 'border-slate-300 bg-white text-slate-900' : 'border-amber-400 bg-amber-50 text-amber-900'}`}
                      >
                        <option value="">Choose a level…</option>
                        {levelsFor(p.id).map((l) => (
                          <option key={l} value={l}>
                            {l}
                            {count(l)}
                          </option>
                        ))}
                      </select>
                    </label>
                  ) : (
                    <span className="text-xs text-slate-600">Arrives on the {ON_LIST[p.status]} list</span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}

        <div>
          {stepped ? (
            <StepHeading n={2} done={placed && over.length === 0} title="Corresponding moves">
              {!placed
                ? 'Place incoming players first: where they play decides where you need room.'
                : over.length > 0
                  ? 'Make room: move or drop players at the levels marked over.'
                  : 'None needed. You can still move or drop players.'}
            </StepHeading>
          ) : (
            <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Your roster</h4>
          )}
          <div className="mt-1 divide-y divide-slate-100 rounded-lg border border-slate-200">
            {order.map((g) => {
              const members = roster.filter(g.has);
              if (members.length === 0) return null;
              const r = row(g.key);
              const isOpen = open.has(g.key);
              const changed = members.filter((p) => own[p.id]).length;
              return (
                <div key={g.key}>
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() =>
                      setOpen((s) => {
                        const next = new Set(s);
                        if (next.has(g.key)) next.delete(g.key);
                        else next.add(g.key);
                        return next;
                      })
                    }
                    className={`flex min-h-11 w-full items-center justify-between gap-2 px-3 text-left text-sm ${r && r.over > 0 ? 'bg-amber-50' : 'hover:bg-slate-50'}`}
                  >
                    <span className="flex items-center gap-1.5">
                      {r && r.over > 0 && <AlertTriangle size={14} aria-hidden="true" className="text-amber-800" />}
                      <span className="font-semibold text-slate-900">{g.label}</span>
                      {r && (
                        <span className="tabular-nums text-slate-600">
                          {r.after}
                          {r.limit !== null && `/${r.limit}`}
                        </span>
                      )}
                      {r && r.over > 0 && <span className="font-medium text-amber-900">· make room for {r.over}</span>}
                    </span>
                    <span className="flex items-center gap-2 text-xs text-slate-500">
                      {changed > 0 && `${changed} move${changed === 1 ? '' : 's'}`}
                      <ChevronDown size={16} aria-hidden="true" className={isOpen ? 'rotate-180' : ''} />
                    </span>
                  </button>
                  {isOpen && (
                    <ul className="divide-y divide-slate-100 border-t border-slate-100">
                      {members.map((p) => (
                        <li key={p.id} className={`flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-2 ${own[p.id] ? 'bg-blue-50/60' : ''}`}>
                          <PlayerText p={p} />
                          {p.isTradeLocked ? (
                            <TradeProposedBadge tradeId={p.pendingTradeId} className="h-10 shrink-0 rounded-lg text-xs" />
                          ) : (
                            <label className="shrink-0">
                              <span className="sr-only">Move for {p.name}</span>
                              <select
                                disabled={checking || readOnly}
                                value={own[p.id] ?? ''}
                                onChange={(e) => onOwn(p.id, e.target.value as OwnChoice)}
                                className="h-10 w-48 max-w-full rounded-lg border border-slate-300 bg-white px-2 text-sm text-slate-900 disabled:opacity-60"
                              >
                                <option value="">{p.status === 'ACTIVE' ? 'Keep' : `Keep on ${ON_LIST[p.status]}`}</option>
                                {p.il60Until
                                  ? null
                                  : p.status === 'ACTIVE'
                                    ? levelsFor(p.id)
                                        .filter((l) => l !== p.level)
                                        .map((l) => (
                                          <option key={l} value={`LEVEL:${l}`}>
                                            Move to {l}
                                            {count(l)}
                                          </option>
                                        ))
                                    : levelsFor(p.id).map((l) => (
                                        <option key={l} value={`ACTIVATE:${l}`}>
                                          Activate at {l}
                                          {count(l)}
                                        </option>
                                      ))}
                                <option value="DROP">Drop</option>
                              </select>
                            </label>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}

function StepHeading({ n, done, title, children }: { n: number; done: boolean; title: string; children: React.ReactNode }) {
  return (
    <div className="mb-2 flex items-start gap-2">
      <span
        aria-hidden="true"
        className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${done ? 'bg-blue-100 text-blue-800' : 'bg-slate-900 text-white'}`}
      >
        {done ? <Check size={14} /> : n}
      </span>
      <div>
        <h4 className="text-sm font-semibold text-slate-900">
          <span className="sr-only">
            Step {n}
            {done ? ', done' : ''}:{' '}
          </span>
          {title}
        </h4>
        <p className="text-xs text-slate-600">{children}</p>
      </div>
    </div>
  );
}

function PlayerText({ p }: { p: BuilderPlayer }) {
  return (
    <div className="min-w-0">
      <div className="flex items-baseline gap-2">
        <span className="truncate text-sm font-semibold text-slate-900">{p.name}</span>
        {p.rank !== null && <span className="shrink-0 text-xs font-semibold text-violet-700">#{p.rank}</span>}
      </div>
      <div className="text-xs text-slate-600">{[p.position, p.level, p.age !== null && `Age ${p.age}`, p.eta && `ETA ${p.eta}`].filter(Boolean).join(' · ')}</div>
      {p.line && <div className="truncate text-xs tabular-nums text-slate-500">{p.line}</div>}
      {p.il60Until && <div className="text-xs text-slate-600">On the 60-day IL until {formatDay(p.il60Until)}: can only be dropped.</div>}
    </div>
  );
}

const formatDay = (iso: string) => new Date(iso).toLocaleDateString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric' });
