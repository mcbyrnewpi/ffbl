// The trade builder. One model on every screen: browse a team's assets, tap + to add one, and
// watch each team's roster after the trade. On wide screens the trade sits beside the list; on
// phones it lives in a tray at the bottom. Reviewing swaps the list for a summary on the same
// page, where you choose your own corresponding moves and send the offer. Data comes from
// server/trades/builder-data; the counting is lib/trade-draft, the same code the server uses.
'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertTriangle, ArrowLeft, Plus, Search, X } from 'lucide-react';
import { pickMatches, pickName, pickSpotText, pickTradeName } from '@/lib/picks';
import { addAsset, addTeam, onlyLevels, receiversFor, removeAsset, removeTeam, rosterImpact, yourMoves, type AssetKind, type TradeDraft } from '@/lib/trade-draft';
import { fetchLevelOptions } from '@/lib/level-options';
import type { LevelOption } from '@/server/roster/eligibility';
import { builderSetup } from '@/lib/trade-builder-setup';
import type { ProjectedPlayer } from '@/server/trades/projection';
import type { BuilderData } from '@/server/trades/builder-data';
import AssetRow, { type AssetRowData } from './AssetRow';
import DealPanel, { type DealTeam } from './DealPanel';
import RosterImpactStrip from './RosterImpactStrip';
import Sheet from './Sheet';
import YourMoves from './YourMoves';
import type { OwnChoice, Placement } from '@/lib/trade-moves';
import TradeFlowDiagram from '../TradeFlowDiagram';
import type { UIAsset } from '../ui-asset';

type Filter = 'ALL' | 'MLB' | 'MINORS' | 'LISTS' | 'PICKS';
const FILTERS: { id: Filter; label: string }[] = [
  { id: 'ALL', label: 'All' },
  { id: 'MLB', label: 'MLB' },
  { id: 'MINORS', label: 'Minors' },
  { id: 'LISTS', label: 'IL / NA' },
  { id: 'PICKS', label: 'Picks' },
];
const POSITIONS = ['All', 'C', '1B', '2B', '3B', 'SS', 'OF', 'SP', 'RP'];
const MINOR_LEVELS = new Set(['AAA', 'AA', 'A']);
// Days an offer stays open; 0 means it never expires. Seven unless the proposer changes it.
const EXPIRY_DAYS = [1, 2, 3, 4, 5, 6, 7, 14, 0];

type Props = BuilderData & {
  viewerTeamId: string;
  /** Proposing is the team's approval, so only its primary manager can (decided 2026-12-18). */
  canPropose: boolean;
  /** From the link that opened the builder. */
  start: { addPlayerId?: string; addPickId?: string; partnerTeamId?: string };
};

type Pending = {
  kind: AssetKind;
  id: string;
  fromTeamId: string;
  name: string;
};

export default function TradeBuilder({ viewerTeamId, teams, players, picks, settings, deadlinePassed, counter, canPropose, start }: Props) {
  const router = useRouter();
  const [setup] = useState(() => builderSetup({ viewerTeamId, players, picks, counter, ...start }));
  const [draft, setDraft] = useState<TradeDraft>(setup.draft);
  const [browsing, setBrowsing] = useState(setup.browsing);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('ALL');
  const [position, setPosition] = useState('All');
  const [pending, setPending] = useState<Pending | null>(null);
  const [addingTeam, setAddingTeam] = useState(false);
  const [dealOpen, setDealOpen] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [expiresInDays, setExpiresInDays] = useState(7);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [note, setNote] = useState('');
  // Which levels each player may go to, fetched when the review opens and kept for next time.
  const [levelOptions, setLevelOptions] = useState<Record<string, LevelOption[]>>({});
  const [checkingLevels, setCheckingLevels] = useState(false);
  const [levelsFailed, setLevelsFailed] = useState(false);
  // A message shows only when something is taken out, with Undo. Adding needs none: the row
  // says "In trade" and the tray count changes, so screen readers get a quiet announcement.
  const [toast, setToast] = useState<{
    text: string;
    undo?: TradeDraft;
  } | null>(null);
  const [announcement, setAnnouncement] = useState('');
  // Your corresponding moves, chosen on the review step and kept if you go back to edit.
  const [own, setOwn] = useState<Record<string, OwnChoice>>({});
  const [placements, setPlacements] = useState<Record<string, Placement>>({});

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(timer);
  }, [toast]);

  const teamName = (id: string) => teams.find((t) => t.id === id)?.name ?? 'Unknown team';
  const teamNames = useMemo(() => Object.fromEntries(teams.map((t) => [t.id, t.name])), [teams]);
  const rosters = useMemo(() => {
    const byTeam: Record<string, ProjectedPlayer[]> = {};
    for (const p of players)
      (byTeam[p.teamId] ??= []).push({
        id: p.id,
        level: p.level,
        status: p.status,
      });
    return byTeam;
  }, [players]);
  const nameOf = (kind: AssetKind, id: string) => {
    if (kind === 'PLAYER') return players.find((p) => p.id === id)?.name ?? 'Unknown player';
    const k = picks.find((p) => p.id === id);
    return k ? pickTradeName(k, teamName(k.originalTeamId), k.spot) : 'Unknown pick';
  };

  // What the list shows for the team being browsed.
  const rows: AssetRowData[] = useMemo(() => {
    const q = query.trim().toLowerCase();
    const playerRows: AssetRowData[] = players
      .filter((p) => p.teamId === browsing)
      .filter((p) =>
        filter === 'ALL'
          ? true
          : filter === 'MLB'
            ? p.level === 'MLB' && p.status === 'ACTIVE'
            : filter === 'MINORS'
              ? MINOR_LEVELS.has(p.level ?? '') && p.status === 'ACTIVE'
              : filter === 'LISTS'
                ? p.status !== 'ACTIVE'
                : false,
      )
      .filter((p) => position === 'All' || p.position === position)
      .filter((p) => !q || p.name.toLowerCase().includes(q))
      .map((p) => ({ kind: 'PLAYER', ...p }));
    const pickRows: AssetRowData[] =
      (filter === 'ALL' || filter === 'PICKS') && position === 'All'
        ? picks
            .filter((k) => k.currentTeamId === browsing)
            .filter((k) => !q || pickMatches(q, { ...k, originalTeamName: teamName(k.originalTeamId), currentTeamName: teamName(k.currentTeamId) }))
            .map((k) => ({
              kind: 'PICK',
              id: k.id,
              name: k.spot ? `${pickName(k)} · ${pickSpotText(k.spot)}` : pickName(k),
              detail: k.originalTeamId === k.currentTeamId ? 'Own pick' : `via ${teamName(k.originalTeamId)}`,
              isTradeLocked: k.isTradeLocked,
              pendingTradeId: k.pendingTradeId,
            }))
        : [];
    return [...playerRows, ...pickRows];
    // teamName only reads `teams`, which is listed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [players, picks, teams, browsing, filter, position, query]);

  // A traded asset as a read-only row for the review step: full detail, pick named by its team.
  const reviewRow = (kind: AssetKind, id: string): AssetRowData => {
    if (kind === 'PLAYER') {
      const p = players.find((x) => x.id === id);
      if (p) return { kind: 'PLAYER', ...p };
    }
    const k = picks.find((x) => x.id === id);
    return {
      kind: 'PICK',
      id,
      name: nameOf(kind, id),
      detail: k ? `Round ${k.round} · ${k.year} draft` : 'Draft pick',
    };
  };

  const commit = (asset: Pending, toTeamId: string) => {
    setAnnouncement(`${asset.name} added, going to ${teamName(toTeamId)}.`);
    setDraft((d) => addAsset(d, asset, toTeamId));
    setPending(null);
  };

  const handleAdd = (asset: Pending) => {
    const receivers = receiversFor(addTeam(draft, asset.fromTeamId), asset.fromTeamId);
    if (receivers.length === 1) commit(asset, receivers[0]);
    else setPending(asset); // none yet (your own asset, no partner) or several: ask
  };

  const plan = yourMoves(draft, viewerTeamId, rosters, own, placements);
  const dealTeams: DealTeam[] = draft.teamIds.map((id) => ({
    id,
    name: teamName(id),
    isViewer: id === viewerTeamId,
    impact: rosterImpact(draft, id, rosters, settings, id === viewerTeamId ? plan.moves : undefined).rows,
    receives: draft.assets
      .filter((a) => a.toTeamId === id)
      .map((a) => ({
        id: a.id,
        name: nameOf(a.kind, a.id),
        fromName: teamName(a.fromTeamId),
      })),
  }));
  const teamsOver = dealTeams.filter((t) => t.impact.some((r) => r.over > 0));
  const canReview = draft.assets.length > 0 && draft.teamIds.length > 1;
  const goingTo = (assetId: string) => {
    const a = draft.assets.find((x) => x.id === assetId);
    return a ? teamName(a.toTeamId) : null;
  };
  const otherTeams = teams.filter((t) => !draft.teamIds.includes(t.id));

  // Taking a team out takes its assets with it, so that's undoable.
  const takeOutTeam = (id: string) => {
    const lost = draft.assets.filter((a) => a.fromTeamId === id || a.toTeamId === id).length;
    const before = draft;
    setDraft((d) => removeTeam(d, id));
    if (browsing === id) setBrowsing(viewerTeamId);
    if (lost > 0) setToast({ text: `${teamName(id)} taken out, with ${lost} asset${lost === 1 ? '' : 's'}.`, undo: before });
    else setAnnouncement(`${teamName(id)} taken out of the trade.`);
  };

  const deal = (compact: boolean) => (
    <DealPanel
      teams={dealTeams}
      compact={compact}
      limitsOff={!settings.enforceRosterLimits}
      onRemoveTeam={takeOutTeam}
      onRemoveAsset={(id) => setDraft((d) => removeAsset(d, id))}
      onBrowse={(id) => {
        setBrowsing(id);
        setDealOpen(false);
      }}
    />
  );

  // Your moves only offer levels each player is eligible for: fetch them for your roster and the
  // players coming in, then fill in any incoming player with only one level open to him.
  const openReview = async () => {
    setDealOpen(false);
    setToast(null);
    setReviewOpen(true);
    window.scrollTo({ top: 0 });

    const incomingIds = draft.assets.filter((a) => a.kind === 'PLAYER' && a.toTeamId === viewerTeamId).map((a) => a.id);
    const ids = [...incomingIds, ...players.filter((p) => p.teamId === viewerTeamId).map((p) => p.id)];
    const missingIds = ids.filter((id) => !levelOptions[id]);
    let known = levelOptions;
    if (missingIds.length > 0) {
      setCheckingLevels(true);
      try {
        known = { ...levelOptions, ...(await fetchLevelOptions(missingIds)) };
        setLevelOptions(known);
        setLevelsFailed(false);
      } catch {
        setLevelsFailed(true); // every level is offered, and the server still checks
      }
      setCheckingLevels(false);
    }
    setPlacements((pl) => ({ ...pl, ...onlyLevels(incomingIds, known, pl) }));
  };

  const reviewButton = (
    <button
      type="button"
      disabled={!canReview}
      onClick={openReview}
      className="h-11 w-full rounded-lg bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-300"
    >
      Review trade
    </button>
  );

  const overText = (t: DealTeam) => {
    const over = t.impact
      .filter((r) => r.over > 0)
      .map((r) => `${r.over} over at ${r.label}`)
      .join(' and ');
    // Another team's limits are its own business: a note, not a warning.
    return t.isViewer ? `You'd be ${over}. Make room in Your moves below.` : `${t.name} would be ${over}. They'll choose their moves when they approve.`;
  };

  // The review step replaces the builder on the same page; "Back to edit" returns with the
  // trade intact. Room here for your own corresponding moves in the next version.
  const viewer = dealTeams.find((t) => t.isViewer);
  const movesDone = plan.missing.length === 0 && !viewer?.impact.some((r) => r.over > 0);
  const canSend = movesDone && canPropose && !deadlinePassed && !sending;
  const blocker = deadlinePassed
    ? "The trade deadline has passed, so offers can't be sent."
    : !canPropose
      ? "Only your team's primary manager can propose trades."
      : !movesDone
        ? 'Finish your moves to send this offer.'
        : null;

  const send = async () => {
    setSending(true);
    setSendError(null);
    const m = plan.moves;
    const anyMoves = m.drops.length + m.levelChanges.length + m.statusChanges.length + m.placements.length > 0;
    try {
      const res = await fetch('/api/trades/propose', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          initiatingTeamId: viewerTeamId,
          expiresInDays,
          assets: draft.assets.map((a) => ({
            fromTeamId: a.fromTeamId,
            toTeamId: a.toTeamId,
            playerId: a.kind === 'PLAYER' ? a.id : null,
            draftPickId: a.kind === 'PICK' ? a.id : null,
          })),
          correspondingMoves: anyMoves ? m : null,
          counteringTradeId: counter?.tradeId ?? null,
          note,
        }),
      });
      if (!res.ok) {
        // The server says why: an ineligible move, a player already in another trade, the deadline.
        const data = await res.json().catch(() => null);
        setSendError(data?.error ?? 'Something went wrong sending the offer. Try again.');
        setSending(false);
        return;
      }
      router.push('/trades?success=true');
    } catch {
      setSendError('Something went wrong sending the offer. Check your connection and try again.');
      setSending(false);
    }
  };

  // Whose assets to show, and adding a team.
  // Each other team in the trade has its own ×, so taking one out is a tap on any screen.
  const teamTabs = (
    <div className="flex flex-wrap gap-2" role="group" aria-label="Whose assets to show">
      {draft.teamIds.map((id) => {
        const on = browsing === id;
        const removable = id !== viewerTeamId;
        return (
          <div key={id} className={`flex h-11 overflow-hidden rounded-lg border ${on ? 'border-blue-600 bg-blue-600 text-white' : 'border-slate-200 bg-white text-slate-700 hover:border-blue-300'}`}>
            <button type="button" aria-pressed={on} onClick={() => setBrowsing(id)} className={`h-full text-sm font-medium ${removable ? 'pl-3 pr-1' : 'px-3'}`}>
              {teamName(id)}
            </button>
            {removable && (
              <button
                type="button"
                onClick={() => takeOutTeam(id)}
                aria-label={`Take ${teamName(id)} out of the trade`}
                className={`flex h-full w-10 items-center justify-center ${on ? 'text-blue-100 hover:bg-blue-700' : 'text-slate-400 hover:bg-slate-100 hover:text-slate-700'}`}
              >
                <X size={16} aria-hidden="true" />
              </button>
            )}
          </div>
        );
      })}
      {!draft.teamIds.includes(browsing) && (
        <button type="button" aria-pressed className="h-11 rounded-lg border border-blue-600 bg-blue-600 px-3 text-sm font-medium text-white">
          {teamName(browsing)}
        </button>
      )}
      {otherTeams.length > 0 && (
        <button
          type="button"
          onClick={() => setAddingTeam(true)}
          className="flex h-11 items-center gap-1 rounded-lg border border-dashed border-slate-300 px-3 text-sm font-medium text-slate-600 hover:border-blue-400 hover:text-blue-700"
        >
          <Plus size={16} aria-hidden="true" /> Add team
        </button>
      )}
    </div>
  );

  const announcer = (
    <p role="status" className="sr-only">
      {announcement}
    </p>
  );
  const toastEl = toast && (
    <div
      role="status"
      className="fixed inset-x-4 bottom-28 z-50 mx-auto flex max-w-md items-center justify-between gap-3 rounded-lg bg-slate-900 px-4 py-3 text-sm text-white shadow-lg lg:inset-x-auto lg:right-6 lg:bottom-6 lg:mx-0 lg:w-96"
    >
      <span className="min-w-0 truncate">{toast.text}</span>
      <div className="flex shrink-0 gap-1">
        {toast.undo && (
          <button
            type="button"
            onClick={() => {
              if (toast.undo) setDraft(toast.undo);
              setToast(null);
            }}
            className="rounded px-2 py-1 font-semibold text-blue-200 hover:bg-white/10"
          >
            Undo
          </button>
        )}
        <button type="button" onClick={() => setToast(null)} aria-label="Dismiss" className="rounded px-2 py-1 text-slate-300 hover:bg-white/10">
          ✕
        </button>
      </div>
    </div>
  );

  if (reviewOpen) {
    return (
      <div className="pb-28 lg:pb-0">
        <button
          type="button"
          onClick={() => setReviewOpen(false)}
          className="mb-3 flex h-10 items-center gap-1.5 rounded-lg px-2 -ml-2 text-sm font-medium text-blue-700 hover:bg-blue-50"
        >
          <ArrowLeft size={16} aria-hidden="true" /> Back to edit
        </button>
        <h2 className="mb-3 text-lg font-semibold text-slate-900">{counter ? 'Review your counter-offer' : 'Review your offer'}</h2>

        {/* Who sends what to whom: only for 3+ teams, where the cards alone get hard to follow.
            Wide screens only, as on the trade page. */}
        {draft.teamIds.length > 2 && (
          <div className="mb-4 hidden rounded-xl border border-slate-200 bg-white p-4 shadow-sm lg:block">
            <h3 className="mb-2 text-sm font-semibold text-slate-900">Who gets what</h3>
            <TradeFlowDiagram
              tradeAssetsList={draft.assets.map(
                (a) =>
                  ({
                    id: a.id,
                    type: a.kind,
                    name: nameOf(a.kind, a.id),
                    sourceTeamId: a.fromTeamId,
                    currentZone: `trade-block-${a.toTeamId}`,
                  }) as UIAsset,
              )}
              involvedTeamIds={draft.teamIds}
              teamNames={teamNames}
            />
          </div>
        )}

        <div className={`grid gap-3 ${dealTeams.length > 2 ? 'lg:grid-cols-3' : 'lg:grid-cols-2'}`}>
          {dealTeams.map((t) => {
            const gives = draft.assets.filter((a) => a.fromTeamId === t.id);
            return (
              <section key={t.id} aria-labelledby={`rv-${t.id}`} className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
                <div className="flex items-baseline justify-between gap-2 bg-slate-800 px-4 py-3 text-white">
                  {/* "!": the global heading colour would win otherwise (see DealPanel). */}
                  <h3 id={`rv-${t.id}`} className="text-sm font-semibold !text-white">
                    {t.name} {t.isViewer && <span className="font-normal text-slate-300">(you)</span>}
                  </h3>
                  <span className="text-xs text-slate-300">
                    Gets {t.receives.length} · Gives {gives.length}
                  </span>
                </div>

                <p className="px-4 pt-3 text-xs font-semibold uppercase tracking-wide text-slate-500">Receives</p>
                {t.receives.length ? (
                  <ul className="divide-y divide-slate-100 px-1">
                    {draft.assets
                      .filter((a) => a.toTeamId === t.id)
                      .map((a) => (
                        <AssetRow key={a.id} asset={reviewRow(a.kind, a.id)} from={teamName(a.fromTeamId)} />
                      ))}
                  </ul>
                ) : (
                  <p className="px-4 py-2 text-sm text-slate-500">Nothing</p>
                )}

                <div className="border-t border-slate-100 px-4 py-3">
                  <p className="text-xs text-slate-600">
                    <span className="font-semibold text-slate-700">Gives up: </span>
                    {gives.length ? gives.map((a) => nameOf(a.kind, a.id)).join(', ') : 'nothing'}
                  </p>
                  <p className="mb-1 mt-3 text-xs font-semibold uppercase tracking-wide text-slate-500">Roster after this trade</p>
                  <RosterImpactStrip rows={t.impact} compact />
                  {t.impact.some((r) => r.over > 0) &&
                    (t.isViewer ? (
                      <p className="mt-2 flex items-start gap-1 text-xs text-amber-900">
                        <AlertTriangle size={12} aria-hidden="true" className="mt-0.5 shrink-0" />
                        {overText(t)}
                      </p>
                    ) : (
                      <p className="mt-2 text-xs text-slate-600">{overText(t)}</p>
                    ))}
                </div>
              </section>
            );
          })}
        </div>

        <div className="mt-4">
          <YourMoves
            incoming={draft.assets.filter((a) => a.kind === 'PLAYER' && a.toTeamId === viewerTeamId).flatMap((a) => players.filter((p) => p.id === a.id))}
            roster={players.filter((p) => p.teamId === viewerTeamId && !draft.assets.some((a) => a.id === p.id && a.fromTeamId === viewerTeamId))}
            impact={viewer?.impact ?? []}
            options={levelsFailed ? null : levelOptions}
            checking={checkingLevels}
            limitsOff={!settings.enforceRosterLimits}
            overFromTrade={rosterImpact(draft, viewerTeamId, rosters, settings)
              .rows.filter((r) => r.over > 0)
              .map((r) => r.key)}
            own={own}
            placements={placements}
            missing={plan.missing}
            onOwn={(id, choice) => setOwn((o) => ({ ...o, [id]: choice }))}
            onPlace={(id, level) => setPlacements((pl) => ({ ...pl, [id]: level }))}
          />
        </div>

        <div className="mt-4 space-y-4 lg:max-w-2xl">
          <label className="block">
            <span className="text-sm font-medium text-slate-900">
              Note to {new Intl.ListFormat('en', { type: 'conjunction' }).format(draft.teamIds.filter((id) => id !== viewerTeamId).map(teamName))} (optional)
            </span>
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              maxLength={1000}
              rows={3}
              placeholder="Why this works for you…"
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-2 text-sm text-slate-900 outline-none focus:border-blue-500"
            />
            <span className="text-xs text-slate-500">Only the teams in this trade see it, in the offer email and on the trade page.</span>
          </label>

          <label className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3">
            <span className="text-sm font-medium text-slate-900">Offer expires</span>
            <select
              value={expiresInDays}
              onChange={(e) => setExpiresInDays(Number(e.target.value))}
              className="h-10 rounded-lg border border-slate-300 bg-white px-2 text-sm text-slate-900"
            >
              {EXPIRY_DAYS.map((d) => (
                <option key={d} value={d}>
                  {d === 0 ? 'Never' : `In ${d} day${d === 1 ? '' : 's'}`}
                </option>
              ))}
            </select>
          </label>

          {sendError && (
            <p role="alert" className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-900">
              <AlertTriangle size={16} aria-hidden="true" className="mt-0.5 shrink-0" />
              {sendError}
            </p>
          )}

          <div className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white px-4 py-3 shadow-lg lg:static lg:border-0 lg:bg-transparent lg:p-0 lg:shadow-none">
            {blocker && <p className="mb-2 text-center text-xs text-slate-600">{blocker}</p>}
            <button
              type="button"
              disabled={!canSend}
              onClick={send}
              className="h-11 w-full rounded-lg bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-300"
            >
              {sending ? 'Sending…' : counter ? 'Send counter-offer' : 'Send offer'}
            </button>
          </div>
        </div>
        {toastEl}
        {announcer}
      </div>
    );
  }

  return (
    <div className="pb-32 lg:pb-0">
      {deadlinePassed && (
        <p role="status" className="mb-4 flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          <AlertTriangle size={16} aria-hidden="true" className="mt-0.5 shrink-0" />
          The trade deadline has passed. You can still build a trade, but offers can&apos;t be sent.
        </p>
      )}

      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:items-start lg:gap-6">
        {/* The trade: beside the list on wide screens, in the tray on phones */}
        {/* Fits the window: the team cards scroll inside it and the button stays in view */}
        <aside className="hidden lg:sticky lg:top-4 lg:flex lg:max-h-[calc(100vh-2rem)] lg:flex-col">
          <h2 className="mb-2 text-lg font-semibold text-slate-900">This trade</h2>
          <div className="min-h-0 flex-1 overflow-y-auto pb-1">{deal(false)}</div>
          <div className="pt-3">{reviewButton}</div>
        </aside>

        {/* The asset list */}
        {/* On wide screens, one card with its own heading, so it lines up with "This trade" */}
        <section aria-labelledby="add-heading">
          <h2 id="add-heading" className="mb-2 text-lg font-semibold text-slate-900 max-lg:sr-only">
            Add players and picks
          </h2>
          <div className="lg:rounded-xl lg:border lg:border-slate-200 lg:bg-white lg:shadow-sm">
            <div className="lg:border-b lg:border-slate-200 lg:p-3">
              {teamTabs}

              <div className="mt-3 flex gap-2">
                <label className="relative flex-1">
                  <span className="sr-only">Search {teamName(browsing)}</span>
                  <Search size={16} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={`Search ${teamName(browsing)}`}
                    className="h-10 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-sm outline-none focus:border-blue-400"
                  />
                </label>
                <label>
                  <span className="sr-only">Position</span>
                  <select value={position} onChange={(e) => setPosition(e.target.value)} className="h-10 rounded-lg border border-slate-200 bg-white px-2 text-sm">
                    {POSITIONS.map((p) => (
                      <option key={p} value={p}>
                        {p === 'All' ? 'All positions' : p}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="mt-2 flex gap-1.5 overflow-x-auto pb-1" role="group" aria-label="Show">
                {FILTERS.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    aria-pressed={filter === f.id}
                    onClick={() => setFilter(f.id)}
                    className={`h-9 shrink-0 rounded-lg border px-3 text-sm font-medium ${filter === f.id ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 bg-white text-slate-700'}`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            <ul className="mt-3 divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white shadow-sm lg:mt-0 lg:rounded-t-none lg:border-0 lg:shadow-none">
              {rows.length === 0 && <li className="px-3 py-6 text-center text-sm text-slate-500">Nothing matches. Try another filter.</li>}
              {rows.map((row) => (
                <AssetRow
                  key={row.id}
                  asset={row}
                  goingTo={goingTo(row.id)}
                  onAdd={() =>
                    handleAdd({
                      kind: row.kind,
                      id: row.id,
                      fromTeamId: browsing,
                      name: nameOf(row.kind, row.id),
                    })
                  }
                  onRemove={() => setDraft((d) => removeAsset(d, row.id))}
                />
              ))}
            </ul>
          </div>
        </section>
      </div>

      {/* Phone tray */}
      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white px-4 py-4 shadow-lg lg:hidden">
        <button type="button" onClick={() => setDealOpen(true)} className="flex w-full items-center justify-between gap-3 text-left">
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold text-slate-900">
              {draft.assets.length === 0 ? 'No assets yet' : `${draft.assets.length} asset${draft.assets.length === 1 ? '' : 's'}`} · {draft.teamIds.map(teamName).join(' ↔ ')}
            </div>
            {teamsOver.some((t) => t.isViewer) ? (
              <div className="flex items-center gap-1 text-xs font-medium text-amber-800">
                <AlertTriangle size={12} aria-hidden="true" /> You&apos;d be over a limit: make room when you review
              </div>
            ) : teamsOver.length > 0 ? (
              <div className="text-xs text-slate-600">
                {teamsOver.map((t) => t.name).join(' and ')} would be over a limit. They&apos;ll choose their moves.
              </div>
            ) : (
              <div className="text-xs text-slate-500">Tap to see the trade and each roster after it</div>
            )}
          </div>
          <span className="flex h-12 shrink-0 items-center rounded-lg border border-slate-200 px-4 text-sm font-semibold text-slate-700">View</span>
        </button>
      </div>

      {dealOpen && (
        <Sheet title="This trade" onClose={() => setDealOpen(false)} footer={reviewButton}>
          <div className="p-3">{deal(true)}</div>
        </Sheet>
      )}

      {pending && (
        <Sheet title={`Send ${pending.name} to…`} onClose={() => setPending(null)}>
          <ul className="divide-y divide-slate-100">
            {(receiversFor(addTeam(draft, pending.fromTeamId), pending.fromTeamId).length > 0
              ? receiversFor(addTeam(draft, pending.fromTeamId), pending.fromTeamId)
              : teams.filter((t) => t.id !== pending.fromTeamId).map((t) => t.id)
            ).map((id) => (
              <li key={id}>
                <button
                  type="button"
                  onClick={() => commit(pending, id)}
                  className="flex h-12 w-full items-center px-4 text-left text-sm font-medium text-slate-900 hover:bg-slate-50"
                >
                  {teamName(id)}
                </button>
              </li>
            ))}
          </ul>
        </Sheet>
      )}

      {addingTeam && (
        <Sheet title="Add a team to the trade" onClose={() => setAddingTeam(false)}>
          <ul className="divide-y divide-slate-100">
            {otherTeams.map((t) => (
              <li key={t.id}>
                <button
                  type="button"
                  onClick={() => {
                    setDraft((d) => addTeam(d, t.id));
                    setBrowsing(t.id);
                    setAddingTeam(false);
                  }}
                  className="flex h-12 w-full items-center px-4 text-left text-sm font-medium text-slate-900 hover:bg-slate-50"
                >
                  {t.name}
                </button>
              </li>
            ))}
          </ul>
        </Sheet>
      )}

      {toastEl}
      {announcer}
    </div>
  );
}
