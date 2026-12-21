// src/components/trades/CorrespondingMovesModal.tsx
// The moves a team commits to with a trade: a level for each player it receives, and
// drops, level moves or activations to make room. Counts come from the same code the
// server checks with (src/lib/trade-moves.ts). Levels a player isn't eligible for are
// shown disabled, with the reason.
"use client";

import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Lock } from 'lucide-react';
import type { CorrespondingMoves } from '@/server/trades/schemas';
import type { LevelOption } from '@/server/roster/eligibility';
import {
  LEVELS,
  choicesFromMoves,
  missingPlacements,
  rosterAfter,
  toMoves,
  type Level,
  type MovesSettings,
  type OwnChoice,
  type Placement,
} from '@/lib/trade-moves';
import { incomingPlayers, outgoingPlayerIds, type AssetLike } from '@/lib/trade-utils';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: (moves: CorrespondingMoves) => void;
  teamId: string;
  tradeAssets: AssetLike[];
  settings: MovesSettings | null;
  /** Proposing, approving, or updating the moves on a held trade: only changes the wording. */
  mode?: 'propose' | 'approve' | 'update';
  /** A trade whose locks to ignore: the one a counter replaces, or the held trade being updated. */
  exceptTradeId?: string;
  /** Moves to start from, such as the team's earlier moves on a held trade. */
  initialMoves?: CorrespondingMoves;
}

type RosterPlayer = {
  id: string;
  firstName: string;
  lastName: string;
  level: string | null;
  status: string;
  il60UnlockDate: string | null;
  isTradeLocked: boolean;
  positions?: { abbrev: string }[];
};

type IncomingRow = { id: string; name: string; level: string | null; status: string };

const STATUS_LABEL: Record<string, string> = { ACTIVE: 'Active', IL: 'IL', IL_60: '60-day IL', NA: 'NA' };
const LIST_STATUSES = ['IL', 'IL_60', 'NA'];

const nameOf = (p: { firstName?: string; lastName?: string } | null | undefined) =>
  p ? `${p.firstName ?? ''} ${p.lastName ?? ''}`.trim() || 'Unknown player' : 'Unknown player';

const formatDate = (d: string) =>
  new Date(d).toLocaleDateString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric' });

/** Level options for many players, a hundred at a time (the endpoint's limit). */
async function fetchLevelOptions(ids: string[]): Promise<Record<string, LevelOption[]>> {
  const result: Record<string, LevelOption[]> = {};
  for (let i = 0; i < ids.length; i += 100) {
    const res = await fetch(`/api/players/level-options?ids=${ids.slice(i, i + 100).map(encodeURIComponent).join(',')}`);
    if (!res.ok) throw new Error('Failed to load level options');
    Object.assign(result, (await res.json()).options);
  }
  return result;
}

const allowed = (options: LevelOption[] | undefined, level: Level) => !options || options.some((o) => o.level === level && o.ok);

/** "Why not AA, A?" with each reason, for the levels a player can't go to. */
function RefusedLevels({ options, exclude }: { options?: LevelOption[]; exclude?: string | null }) {
  const refused = (options ?? []).filter((o): o is Extract<LevelOption, { ok: false }> => !o.ok && o.level !== exclude);
  if (refused.length === 0) return null;
  return (
    <details className="mt-1 text-[11px] text-slate-600">
      <summary className="cursor-pointer font-medium">Why not {refused.map((o) => o.level).join(', ')}?</summary>
      <ul className="mt-1 space-y-0.5 pl-3">
        {refused.map((o) => (
          <li key={o.level}>
            <span className="font-bold">{o.level}:</span> {o.reason}
          </li>
        ))}
      </ul>
    </details>
  );
}

export default function CorrespondingMovesModal({
  isOpen,
  onClose,
  onConfirm,
  teamId,
  tradeAssets,
  settings,
  mode = 'approve',
  exceptTradeId,
  initialMoves,
}: Props) {
  const [roster, setRoster] = useState<RosterPlayer[]>([]);
  const [options, setOptions] = useState<Record<string, LevelOption[]>>({});
  const [optionsFailed, setOptionsFailed] = useState(false);
  const [own, setOwn] = useState<Record<string, OwnChoice>>({});
  const [placements, setPlacements] = useState<Record<string, Placement>>({});
  const [isLoading, setIsLoading] = useState(true);

  // Callers rebuild their asset list on every render, so key on the players themselves
  // and reload only when they change.
  const incomingKey = JSON.stringify(incomingPlayers(teamId, tradeAssets));
  const incoming: IncomingRow[] = useMemo(() => JSON.parse(incomingKey), [incomingKey]);
  const outgoingKey = outgoingPlayerIds(teamId, tradeAssets).join(',');
  const outgoingIds = useMemo(() => outgoingKey.split(',').filter(Boolean), [outgoingKey]);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    const load = async () => {
      setIsLoading(true);
      setOwn({});
      setOptionsFailed(false);
      try {
        const query = exceptTradeId ? `?exceptTrade=${encodeURIComponent(exceptTradeId)}` : '';
        const res = await fetch(`/api/rosters/${teamId}${query}`);
        const data = await res.json();
        const players: RosterPlayer[] = (data.players ?? []).filter((p: RosterPlayer) => p.status !== 'RETIRED');
        let levelOptions: Record<string, LevelOption[]> = {};
        try {
          levelOptions = await fetchLevelOptions([...incoming.map((p) => p.id), ...players.map((p) => p.id)]);
        } catch (error) {
          // Menus then offer every level; the server still refuses an ineligible one, with the reason.
          console.error(error);
          if (!cancelled) setOptionsFailed(true);
        }
        if (cancelled) return;
        setRoster(players);
        setOptions(levelOptions);
        const initial = initialMoves ? choicesFromMoves(initialMoves, players) : { own: {}, placements: {} };
        setOwn(initial.own);
        // An active player keeps his level when it's still legal; otherwise the manager picks.
        setPlacements(
          Object.fromEntries(
            incoming.map((p) => {
              const keep = p.status === 'ACTIVE' && p.level && allowed(levelOptions[p.id], p.level as Level);
              return [p.id, initial.placements[p.id] ?? (keep ? (p.level as Level) : '')];
            }),
          ),
        );
      } catch (error) {
        console.error('Failed to fetch roster', error);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };
    load();
    return () => {
      cancelled = true;
    };
  }, [isOpen, teamId, exceptTradeId, incoming, initialMoves]);

  if (!isOpen || !settings) return null;

  const ownPlayers = roster.filter((p) => !outgoingIds.includes(p.id));
  const moves = toMoves(own, roster, placements);
  // An active player still waiting for a level isn't counted anywhere until one is chosen.
  const counted = incoming.map((p) => (p.status === 'ACTIVE' && !placements[p.id] ? { ...p, level: null } : p));
  const { counts, over } = rosterAfter({ roster, incoming: counted, outgoingIds, moves, settings });
  const unplaced = missingPlacements(incoming, placements);
  const limitsOn = settings.enforceRosterLimits;
  const blockedReason = unplaced.length
    ? `Choose a level for ${incoming.filter((p) => unplaced.includes(p.id)).map((p) => p.name).join(', ')}.`
    : over.length
      ? `Make room first: ${over.join(' ')}`
      : null;

  const tiles: { name: string; count: number; limit: number | null }[] = [
    { name: 'MLB', count: counts.MLB, limit: settings.mlbLimit },
    { name: 'AAA', count: counts.AAA, limit: settings.aaaLimit },
    { name: 'AA', count: counts.AA, limit: settings.aaLimit },
    { name: 'A', count: counts.A, limit: settings.aLimit },
    { name: 'IL', count: counts.IL, limit: settings.ilLimit },
    ...(settings.il60Limit !== null || counts.IL_60 > 0 ? [{ name: '60-day IL', count: counts.IL_60, limit: settings.il60Limit }] : []),
    { name: 'NA', count: counts.NA, limit: settings.naLimit },
  ];

  const setOwnChoice = (playerId: string, choice: OwnChoice) =>
    setOwn((prev) => {
      const next = { ...prev };
      if (choice === '') delete next[playerId];
      else next[playerId] = choice;
      return next;
    });

  // rosterAfter reports nothing over when limits are off, so this only blocks when they're on.
  const canConfirm = !isLoading && !blockedReason;
  const handleConfirm = () => {
    if (canConfirm) onConfirm(moves);
  };

  return (
    <div className="fixed inset-0 bg-slate-900/50 flex items-center justify-center z-50 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="moves-title"
        className="bg-white rounded-xl shadow-lg max-w-xl w-full overflow-hidden flex flex-col max-h-[90vh]"
      >
        <div className="p-6 border-b border-slate-100">
          <h2 id="moves-title" className="text-xl font-bold text-slate-900">
            Your moves for this trade
          </h2>
          <p className="text-sm text-slate-500 mt-1">
            Choose where incoming players go, and make room if your roster would be over a limit.
          </p>
        </div>

        <div className="p-6 overflow-y-auto custom-scrollbar flex-grow bg-slate-50">
          {isLoading ? (
            <div className="text-center py-8 text-slate-400 font-medium">Loading roster data...</div>
          ) : (
            <>
              {/* Roster after the trade */}
              <div className="mb-2 text-sm font-bold text-slate-700">Your roster after the trade</div>
              {!limitsOn && (
                <p className="text-xs text-slate-500 mb-3">Roster limits are switched off, so these counts are for information only.</p>
              )}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-6">
                {tiles.map((t) => {
                  const overBy = t.limit !== null ? t.count - t.limit : 0;
                  const isOver = overBy > 0;
                  return (
                    <div
                      key={t.name}
                      className={`p-3 rounded-lg border flex flex-col ${isOver ? 'bg-red-50 border-red-200' : 'bg-white border-slate-200'}`}
                    >
                      <div className="flex justify-between items-start">
                        <span className="text-sm font-bold text-slate-700">{t.name}</span>
                        <span className={`text-lg font-black ${isOver ? 'text-red-600' : 'text-slate-700'}`}>{t.count}</span>
                      </div>
                      <div className="text-[10px] text-slate-500 mt-1 uppercase tracking-wider font-bold">
                        {t.limit === null ? 'No limit' : `Limit: ${t.limit}`}
                      </div>
                      {isOver && (
                        <div className="flex items-center gap-1 text-[11px] font-bold text-red-700 mt-1">
                          <AlertTriangle size={12} aria-hidden="true" /> Over by {overBy}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {optionsFailed && (
                <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-2 mb-4">
                  Couldn&apos;t check which levels each player is eligible for. The trade will still be checked when you submit.
                </p>
              )}

              {/* Incoming players */}
              {incoming.length > 0 && (
                <>
                  <div className="mb-2 text-sm font-bold text-slate-700">Players you&apos;re receiving</div>
                  <div className="space-y-2 mb-6">
                    {incoming.map((p) => {
                      const opts = options[p.id];
                      const onList = LIST_STATUSES.includes(p.status);
                      const value = placements[p.id] ?? '';
                      const needsChoice = p.status === 'ACTIVE' && !value;
                      return (
                        <div
                          key={p.id}
                          className={`p-3 border rounded-lg ${needsChoice ? 'bg-amber-50 border-amber-300' : 'bg-white border-slate-200'}`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-col min-w-0">
                              <span className="text-sm font-bold text-slate-800 break-words">{p.name}</span>
                              <span className="text-[10px] font-bold text-slate-500 mt-0.5">
                                Now {p.level ?? 'no level'} • {STATUS_LABEL[p.status] ?? p.status}
                              </span>
                            </div>
                            <select
                              value={value}
                              aria-label={`Level for ${p.name}`}
                              onChange={(e) => setPlacements((prev) => ({ ...prev, [p.id]: e.target.value as Placement }))}
                              className="text-xs p-1.5 border rounded-md font-bold bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                            >
                              {onList ? (
                                <option value="">Keep at {p.level ?? 'no level'} ({STATUS_LABEL[p.status]})</option>
                              ) : (
                                <option value="" disabled>
                                  Choose a level
                                </option>
                              )}
                              {LEVELS.map((level) => {
                                const ok = allowed(opts, level);
                                return (
                                  <option key={level} value={level} disabled={!ok}>
                                    {level === p.level ? `Keep at ${level}` : `Place at ${level}`}
                                    {ok ? '' : ' (not eligible)'}
                                  </option>
                                );
                              })}
                            </select>
                          </div>
                          {needsChoice && (
                            <p className="flex items-center gap-1 text-[11px] font-bold text-amber-800 mt-1">
                              <AlertTriangle size={12} aria-hidden="true" />
                              {p.level ? `Not eligible to stay at ${p.level}. Choose a level.` : 'Choose a level.'}
                            </p>
                          )}
                          <RefusedLevels options={opts} />
                        </div>
                      );
                    })}
                  </div>
                </>
              )}

              {/* The team's own players */}
              <div className="mb-2 text-sm font-bold text-slate-700">Your roster</div>
              <p className="text-xs text-slate-500 mb-4">Move, activate or drop players to make room.</p>

              <div className="space-y-2">
                {ownPlayers.map((player) => {
                  const name = nameOf(player);
                  const opts = options[player.id];
                  const choice = own[player.id] ?? '';
                  const isDropped = choice === 'DROP';
                  const onList = LIST_STATUSES.includes(player.status);
                  const il60Until =
                    player.status === 'IL_60' && player.il60UnlockDate && new Date(player.il60UnlockDate) > new Date()
                      ? formatDate(player.il60UnlockDate)
                      : null;

                  return (
                    <div
                      key={player.id}
                      className={`p-3 border rounded-lg transition-colors ${
                        isDropped ? 'bg-red-50 border-red-200' : choice ? 'bg-blue-50 border-blue-200' : 'bg-white border-slate-200'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-col min-w-0">
                          <span className={`text-sm font-bold break-words ${isDropped ? 'text-red-700 line-through' : 'text-slate-800'}`}>
                            {name}
                          </span>
                          <span className="text-[10px] font-bold text-slate-500 mt-0.5">
                            {player.level ?? 'No level'} • {STATUS_LABEL[player.status] ?? player.status} •{' '}
                            {player.positions?.[0]?.abbrev || 'UNK'}
                            {isDropped && ' • Dropping'}
                          </span>
                          {player.isTradeLocked && (
                            <span className="flex items-center gap-1 text-xs font-medium text-slate-600 mt-0.5">
                              <Lock size={12} aria-hidden="true" className="shrink-0" /> Trade proposed
                            </span>
                          )}
                          {il60Until && (
                            <span className="text-[11px] text-slate-600 mt-0.5">On the 60-day IL until {il60Until}: can only be dropped.</span>
                          )}
                        </div>

                        <select
                          value={choice}
                          disabled={player.isTradeLocked}
                          aria-label={`Move for ${name}`}
                          onChange={(e) => setOwnChoice(player.id, e.target.value as OwnChoice)}
                          className={`text-xs p-1.5 border rounded-md font-bold focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-50 disabled:cursor-not-allowed ${
                            choice ? 'bg-white text-slate-900' : 'bg-slate-50 text-slate-600 border-slate-200'
                          }`}
                        >
                          <option value="">
                            {onList ? `Keep on ${STATUS_LABEL[player.status]}` : `Keep at ${player.level ?? 'no level'}`}
                          </option>
                          <option value="DROP">Drop</option>
                          {LEVELS.filter((level) => onList || level !== player.level).map((level) => {
                            const ok = allowed(opts, level) && !il60Until;
                            return (
                              <option key={level} value={onList ? `ACTIVATE:${level}` : `LEVEL:${level}`} disabled={!ok}>
                                {onList ? `Activate to ${level}` : `Move to ${level}`}
                                {allowed(opts, level) ? '' : ' (not eligible)'}
                              </option>
                            );
                          })}
                        </select>
                      </div>
                      <RefusedLevels options={opts} exclude={onList ? null : player.level} />
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>

        <div className="p-4 border-t border-slate-100 bg-white flex flex-col gap-2">
          {!isLoading && blockedReason && (
            <p role="status" className="flex items-start gap-1.5 text-xs font-medium text-slate-700">
              <AlertTriangle size={14} aria-hidden="true" className="shrink-0 mt-0.5 text-amber-600" />
              {blockedReason}
            </p>
          )}
          <div className="flex justify-end gap-3">
            <button onClick={onClose} className="px-4 py-2 text-sm font-bold text-slate-600 hover:bg-slate-100 rounded-lg transition-colors">
              Cancel
            </button>
            <button
              onClick={handleConfirm}
              disabled={!canConfirm}
              className="px-6 py-2 text-sm font-bold text-white rounded-lg transition-colors bg-green-600 enabled:hover:bg-green-700 shadow-sm disabled:bg-slate-300 disabled:shadow-none disabled:cursor-not-allowed"
            >
              {mode === 'propose' ? 'Send offer' : mode === 'update' ? 'Save moves' : 'Approve trade'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
