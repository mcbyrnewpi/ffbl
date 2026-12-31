// src/app/trades/[tradeId]/page.tsx
import { prisma } from '@/lib/prisma';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { canViewTrade, getViewer } from '@/server/auth';
import { actsAsCommish } from '@/server/commish-mode';
import TradeSummary, { type SummaryTeam } from '@/components/trades/TradeSummary';
import TradeFlowDiagram from '@/components/trades/TradeFlowDiagram';
import { summaryRow } from '@/server/trades/summary-rows';
import type { UIAsset } from '@/components/trades/ui-asset';
import TradeActionButtons from '@/components/trades/TradeActionButtons';
import AcceptMovesSection from '@/components/trades/AcceptMovesSection';
import TradeMediaSection from '@/components/trades/TradeMediaSection';
import { analysisView, readAnalysis } from '@/server/ai/analysis';
import { expireTradesAfterResponse } from '@/server/trades/expire-after';
import { displayStatus, etMoment, expiryText } from '@/server/trades/expiry';
import { stuckTeams } from '@/server/trades/engine';
import { heldLine, heldView, movesDue } from '@/server/trades/held-view';
import { loadAcceptMoves } from '@/server/trades/accept-moves';
import { canSeeTradeNote, loadTradeNote } from '@/server/trades/note';
import { cancelNotice } from '@/lib/cancel-notice';
import { loadLeagueState } from '@/server/season/load';
import { deadlinePassed } from '@/server/season/state';

export default async function TradeDetailsPage({ params }: { params: Promise<{ tradeId: string }> }) {
  const resolvedParams = await params;
  const { tradeId } = resolvedParams;

  const viewer = await getViewer();
  const myTeamId = viewer?.teamId ?? undefined;

  const trade = await prisma.trade.findUnique({
    where: { id: tradeId },
    include: {
      assets: {
        include: { fromTeam: true, toTeam: true, player: { include: { positions: { select: { abbrev: true } } } }, draftPick: true }
      },
      approvals: true,
      cancelledByTeam: { select: { name: true } }
    }
  });

  // Pending and cancelled trades are visible only to the teams involved and the
  // commissioner. Everyone else gets a 404, which doesn't confirm the trade exists.
  if (!trade || !canViewTrade(viewer, trade)) notFound();

  expireTradesAfterResponse();
  const now = new Date();
  const status = displayStatus(trade, now);

  const isInitiator = trade.initiatingTeamId === myTeamId;
  
  const userApproval = trade.approvals.find(a => a.teamId === myTeamId);
  const hasApproved = userApproval?.status === 'APPROVED';
  const pendingApprovalsCount = trade.approvals.filter(a => a.status === 'PENDING').length;

  // For the diagram: who sends what to whom, nothing more (no stored MLB profiles).
  const uiAssets: UIAsset[] = trade.assets.map(asset => ({
    id: asset.id,
    type: asset.playerId ? 'PLAYER' : 'PICK',
    dbId: asset.playerId || asset.draftPickId || '',
    name: asset.player ? `${asset.player.firstName} ${asset.player.lastName}` : (asset.pickNameSnapshot || 'Draft Pick'),
    sourceTeamId: asset.fromTeamId,
    currentZone: `trade-block-${asset.toTeamId}`,
  }));

  const involvedTeamIds = Array.from(new Set(trade.assets.flatMap(a => [a.fromTeamId, a.toTeamId])));

  const teamDictionary: Record<string, string> = {};
  trade.assets.forEach(a => {
    teamDictionary[a.fromTeamId] = a.fromTeam.name;
    teamDictionary[a.toTeamId] = a.toTeam.name;
  });

  const initiatorName = teamDictionary[trade.initiatingTeamId] || 'Another Team';

  const summaryTeams: SummaryTeam[] = involvedTeamIds.map((id) => ({
    id,
    name: teamDictionary[id],
    isViewer: id === myTeamId,
    receives: trade.assets.filter((a) => a.toTeamId === id).map((a) => ({ row: summaryRow(a, now), from: a.fromTeam.name })),
  }));

  // Every team approved but it's waiting on a team's moves: the stuck team sees why, live.
  const hold = heldView(status, trade.approvals, teamDictionary, myTeamId);
  const league = await loadLeagueState();
  const movesBy = hold.ownStuck ? movesDue(trade.expiresAt, league.tradeDeadline) : null;
  const ownProblem = hold.ownStuck
    ? ((await stuckTeams(prisma, trade, now)).find((t) => t.teamId === myTeamId)?.problem ?? null)
    : null;

  const statusColors: Record<string, string> = {
    PENDING: "bg-yellow-100 text-yellow-700",
    CANCELLED: "bg-red-100 text-red-700",
    EXPIRED: "bg-slate-100 text-slate-600",
    PROCESSED: "bg-blue-100 text-blue-700",
  };

  // A completed trade is a record, not an offer (owner, 2027-01-01): it's titled by its teams, proposer
  // first, and says when it went through.
  const completed = status === 'PROCESSED';
  const teamsTitle = [trade.initiatingTeamId, ...involvedTeamIds.filter((id) => id !== trade.initiatingTeamId)].map((id) => teamDictionary[id]);
  const title = completed
    ? teamsTitle.length === 2
      ? `${teamsTitle[0]} ⇄ ${teamsTitle[1]}`
      : `${teamsTitle.slice(0, -1).join(', ')}, and ${teamsTitle.at(-1)}`
    : isInitiator
      ? 'Your Proposal'
      : `Offer from ${initiatorName}`;
  const closedOn = trade.closedAt?.toLocaleDateString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', year: 'numeric' });

  const header = (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <Link href="/trades" aria-label="Back to trades" className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-600 font-bold">&larr;</Link>
      <h1 className="text-xl font-bold text-slate-900">{title}</h1>
      <span className={`text-sm px-3 py-1 rounded-full uppercase tracking-wider font-bold ${statusColors[status] || 'bg-slate-100 text-slate-700'}`}>
        {completed ? `✓ Completed${closedOn ? ` ${closedOn}` : ''}` : status}
      </span>
      {status === 'PENDING' && trade.expiresAt && (
        <span className="text-sm font-medium text-slate-500">{expiryText(trade.expiresAt, now)}</span>
      )}
    </div>
  );

  // The viewer's team still has to approve, or the held trade waits on its moves.
  const acceptMoves = await loadAcceptMoves(viewer, trade.id, now);
  const actBlocked = !viewer?.isPrimaryManager
    ? "Only your team's primary manager can respond to trades."
    : deadlinePassed(league, now)
      ? 'The trade deadline has passed, so this trade can no longer be approved.'
      : null;

  // The proposer's note: negotiation talk, so only for the teams in the trade and the commissioner.
  const note = canSeeTradeNote(viewer && { teamId: viewer.teamId, isCommish: await actsAsCommish(viewer) }, trade) ? await loadTradeNote(prisma, trade) : null;
  const noteCard = note && (
    <figure className="rounded-xl border border-slate-200 bg-white px-4 py-3">
      <figcaption className="text-xs font-semibold text-slate-600">
        Note from {trade.proposedByName ? `${trade.proposedByName}, ` : ''}
        {initiatorName}
        <span className="font-normal text-slate-500"> · only the teams in this trade see it</span>
      </figcaption>
      <blockquote className="mt-1 whitespace-pre-line text-sm text-slate-900">{note}</blockquote>
    </figure>
  );

  const autoCancel = cancelNotice(trade);
  const statusNotice =
    (autoCancel && (
      <p className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-medium text-slate-700">
        <strong>Cancelled automatically:</strong> {autoCancel}
      </p>
    )) ||
    (hold.held && (
      <div role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-slate-800">
        <p className="font-semibold">{heldLine(hold)}</p>
        {hold.ownStuck && (
          <p className="mt-1">
            {/* What's wrong is in Your moves just below; here, only what to do and by when. */}
            {ownProblem ? 'Update' : 'Your roster fits now. Save'} your moves below{movesBy ? ` by ${etMoment(movesBy)}` : ''}.
          </p>
        )}
      </div>
    )) ||
    (hold.lapsedBy.length > 0 && (
      <p className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-medium text-slate-700">
        <strong>Expired:</strong> every team approved, but {hold.lapsedBy.join(' and ')} didn&apos;t adjust{' '}
        {hold.lapsedBy.length > 1 ? 'their rosters' : 'its roster'} in time.
      </p>
    ));

  // Every answer sits at the bottom, under Your moves (owner, 2026-12-23): Approve with Counter
  // and Decline beside it, or the proposer's Cancel. The top only says where things stand.
  const actions = viewer && status === 'PENDING' && (
    <TradeActionButtons
      tradeId={trade.id}
      isPrimaryManager={viewer.isPrimaryManager}
      isInitiator={isInitiator}
      status={status}
      redirectTo="/trades"
      hasApproved={hasApproved}
      pendingApprovalsCount={pendingApprovalsCount}
      held={hold.held}
      waitingOn={hold.waitingOn}
      ownStuck={hold.ownStuck}
      onTradePage
    />
  );
  const responding = acceptMoves?.mode === 'approve';

  return (
    <div className="h-full bg-slate-50 min-h-screen px-4 py-8">
      <div className="max-w-5xl mx-auto w-full space-y-8">

        <header className="space-y-3">
          {header}
          {statusNotice || null}
          {noteCard}
          {responding && !actBlocked && (
            <a href="#your-moves" className="inline-flex h-10 items-center rounded-lg px-2 -ml-2 text-sm font-semibold text-blue-700 hover:bg-blue-50">
              Respond to this offer ↓
            </a>
          )}
        </header>

        <TradeSummary teams={summaryTeams} completed={completed} />

        {/* The diagram earns its space only with 3+ teams, where the cards alone get hard to follow. */}
        {involvedTeamIds.length > 2 && (
          <section aria-labelledby="trade-flow" className="hidden lg:block bg-white rounded-xl shadow-sm border border-slate-200 p-6">
            <h2 id="trade-flow" className="mb-4 text-lg font-semibold text-slate-900">How the assets move</h2>
            <TradeFlowDiagram tradeAssetsList={uiAssets} involvedTeamIds={involvedTeamIds} teamNames={teamDictionary} />
          </section>
        )}

        {/* A completed trade reads like a story (owner, 2027-01-01): the deal, then the AI's verdict and takes. */}
        {completed && <TradeMediaSection view={analysisView(readAnalysis(trade.aiAnalysis), trade.closedAt, new Date())} tradeId={trade.id} />}

        {acceptMoves && (
          <AcceptMovesSection tradeId={trade.id} data={acceptMoves} blockedReason={actBlocked} secondaryActions={responding ? actions : undefined} />
        )}
        {/* A held trade has no actions left: the notice and Your moves cover it. */}
        {!responding && !hold.held && actions && <div className="flex justify-end border-t border-slate-200 pt-4">{actions}</div>}

      </div>
    </div>
  );
}
