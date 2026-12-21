// src/components/trades/TradeActionButtons.tsx
"use client";

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import CorrespondingMovesModal from './CorrespondingMovesModal';
import { checkNeedsCorrespondingMoves } from '@/lib/trade-utils';
import Link from 'next/link';
import { AlertTriangle } from 'lucide-react';
import type { CorrespondingMoves } from '@/server/trades/schemas';

interface Props {
  tradeId: string;
  teamId: string; 
  tradeAssets: any[]; 
  settings: any; 
  isInitiator: boolean;
  status: string;
  redirectTo?: string;
  hasApproved?: boolean;
  pendingApprovalsCount?: number;
  isDeadlinePassed?: boolean;
  /** Only a team's primary manager can respond to trades; co-managers see the buttons disabled. */
  isPrimaryManager: boolean;
  /** Every team approved, but it's waiting on a team's moves (see server/trades/held-view.ts). */
  held?: boolean;
  waitingOn?: string[];
  ownStuck?: boolean;
  /** Why the viewer's team is holding it up, worked out live; null when its roster fits now; left out where not checked. */
  ownProblem?: string | null;
  ownMoves?: CorrespondingMoves;
  /** The page already explains the hold above the trade, so show only the button. */
  holdExplainedAbove?: boolean;
}

export default function TradeActionButtons({ 
  tradeId, 
  teamId, 
  tradeAssets, 
  settings, 
  isInitiator, 
  status, 
  redirectTo, 
  hasApproved, 
  pendingApprovalsCount,
  isDeadlinePassed = false,
  isPrimaryManager,
  held = false,
  waitingOn = [],
  ownStuck = false,
  ownProblem,
  ownMoves,
  holdExplainedAbove = false,
}: Props) {
  const router = useRouter();
  const [isLoading, setIsLoading] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);

  if (status !== 'PENDING') return null;

  // Co-managers can see the trade but not act on it (decided 2026-12-18). The API
  // enforces this too; disabling here just keeps the buttons honest.
  const blocked = !isPrimaryManager;
  const blockedNote = blocked ? (
    <span className="text-xs font-medium text-slate-500" role="note">
      Only your team&apos;s primary manager can respond to trades.
    </span>
  ) : null;
  const disabledStyle = 'disabled:opacity-50 disabled:cursor-not-allowed';

  // The moves window doubles as the confirmation when there are levels to choose or room
  // to make; otherwise a plain confirm.
  const handleApproveClick = async () => {
    setIsLoading(true);
    const needsMoves = await checkNeedsCorrespondingMoves(teamId, tradeAssets, settings);
    setIsLoading(false);

    if (needsMoves) {
      setIsModalOpen(true);
    } else if (window.confirm('Are you sure you want to approve this trade?')) {
      executeApproval(null);
    }
  };

  // The actual API call to approve the trade (receives moves from the modal)
  const executeApproval = async (correspondingMoves: any) => {
    setIsModalOpen(false);
    setIsLoading(true);
    try {
      const res = await fetch('/api/trades/approve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tradeId, correspondingMoves })
      });
      
      if (res.ok) {
        const data = await res.json();
        if (data.executed) {
            alert("Trade fully approved and processed!");
        } else {
            // Waiting on other approvals, or on a team to adjust its roster.
            alert(data.status || "Vote recorded! Waiting on other managers.");
        }
        router.refresh(); 
        if (redirectTo) router.push(redirectTo);
      } else {
        const data = await res.json();
        alert(data.error || `Failed to approve trade: Roster limits exceeded?`);
        router.refresh(); // It may have expired or closed since the page loaded
      }
    } catch (error) {
      console.error(error);
      alert('Something went wrong. Check console.');
    } finally {
      setIsLoading(false);
    }
  };

  // A held trade: the stuck team saves new moves, or confirms after making room elsewhere.
  const executeUpdate = async (correspondingMoves: CorrespondingMoves) => {
    setIsModalOpen(false);
    setIsLoading(true);
    try {
      const res = await fetch('/api/trades/moves', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tradeId, correspondingMoves }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok) {
        alert(data?.executed ? 'Trade fully approved and processed!' : data?.status || 'Moves saved.');
        router.refresh();
      } else {
        alert(data?.error || 'Failed to save your moves.');
        router.refresh();
      }
    } catch (error) {
      console.error(error);
      alert('Something went wrong.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleDecline = async () => {
    const actionText = isInitiator ? 'cancel' : 'decline';
    if (!window.confirm(`Are you sure you want to ${actionText} this trade?`)) return;
    
    setIsLoading(true);
    try {
      const res = await fetch('/api/trades/decline', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tradeId })
      });
      
      if (res.ok) {
        router.refresh(); 
        if (redirectTo) router.push(redirectTo);
      } else {
        const data = await res.json();
        alert(data.error || `Failed to ${actionText} trade`);
        router.refresh();
      }
    } catch (error) {
      console.error(error);
      alert('Something went wrong.');
    } finally {
      setIsLoading(false);
    }
  };

  // Every team has approved: no one can back out now (owner, 2026-12-21).
  if (held) {
    const whose = waitingOn.length > 1 ? 'their rosters' : 'its roster';
    if (!ownStuck) {
      if (holdExplainedAbove) return null;
      return (
        <span role="status" className="text-sm font-bold text-amber-800 bg-amber-50 border border-amber-200 px-3 py-1.5 rounded-lg">
          Approved by every team. Waiting on {waitingOn.join(' and ') || 'a team'} to adjust {whose}.
        </span>
      );
    }
    return (
      <div className="flex flex-col items-stretch sm:items-end gap-2 max-w-md">
        {!holdExplainedAbove && (
        <p role="status" className="flex items-start gap-1.5 text-sm text-slate-800 bg-amber-50 border border-amber-200 px-3 py-2 rounded-lg">
          <AlertTriangle size={16} aria-hidden="true" className="shrink-0 mt-0.5 text-amber-600" />
          <span>
            <strong>Every team has approved, but your moves need to change.</strong>{' '}
            {ownProblem === undefined
              ? 'Open the trade to see what needs to change.'
              : (ownProblem ?? 'Your roster fits now. Confirm your moves to complete the trade.')}
          </span>
        </p>
        )}
        <button
          onClick={() => setIsModalOpen(true)}
          disabled={isLoading || blocked || isDeadlinePassed}
          className={`px-6 py-2 bg-green-600 enabled:hover:bg-green-700 text-white text-sm font-bold rounded-lg transition-colors ${disabledStyle}`}
        >
          {isLoading ? 'Saving...' : 'Update your moves'}
        </button>
        {blockedNote}
        {isDeadlinePassed && (
          <span className="text-xs font-medium text-slate-500" role="note">
            The trade deadline has passed, so this trade can no longer be completed.
          </span>
        )}
        <CorrespondingMovesModal
          isOpen={isModalOpen}
          onClose={() => setIsModalOpen(false)}
          onConfirm={executeUpdate}
          teamId={teamId}
          tradeAssets={tradeAssets}
          settings={settings}
          mode="update"
          exceptTradeId={tradeId}
          initialMoves={ownMoves}
        />
      </div>
    );
  }

  // UI for the Proposer or anyone who has already Approved
  if (isInitiator || hasApproved) {
    return (
      <div className="flex items-center gap-3">
        {pendingApprovalsCount !== undefined && pendingApprovalsCount > 0 && (
          <span className="text-sm font-bold text-amber-700 bg-amber-100 px-3 py-1.5 rounded-lg">
            Pending {pendingApprovalsCount} Approval{pendingApprovalsCount !== 1 ? 's' : ''}
          </span>
        )}
        <button 
          onClick={handleDecline} 
          disabled={isLoading || blocked}
          className={`px-6 py-2 bg-red-50 enabled:hover:bg-red-100 text-red-600 text-sm font-bold rounded-lg transition-colors ${disabledStyle}`}
        >
          {isLoading ? 'Cancelling...' : 'Cancel Trade'}
        </button>
        {blockedNote}
      </div>
    );
  }

  // UI for someone who needs to respond
  return (
    <>
      <button 
        onClick={handleApproveClick}
        disabled={isLoading || blocked}
        className={`px-6 py-2 bg-green-600 enabled:hover:bg-green-700 text-white text-sm font-bold rounded-lg transition-colors ${disabledStyle}`}
      >
        {isLoading ? 'Processing...' : 'Approve Deal'}
      </button>
      
      {blocked ? (
        <span aria-disabled="true" className="px-6 py-2 bg-slate-100 text-slate-700 text-sm font-bold rounded-lg opacity-50 cursor-not-allowed flex items-center justify-center">
          Counter Offer
        </span>
      ) : (
        <Link href={`/trades/build?counter=${tradeId}`} className="px-6 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-bold rounded-lg transition-colors flex items-center justify-center">
          Counter Offer
        </Link>
      )}
      
      <button 
        onClick={handleDecline}
        disabled={isLoading || blocked} 
        className={`px-6 py-2 bg-red-50 enabled:hover:bg-red-100 text-red-600 text-sm font-bold rounded-lg transition-colors ${disabledStyle}`}
      >
        {isLoading ? 'Declining...' : 'Decline'}
      </button>
      {blockedNote}

      <CorrespondingMovesModal 
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        onConfirm={executeApproval}
        teamId={teamId}
        tradeAssets={tradeAssets}
        settings={settings}
        mode="approve"
      />
    </>
  );
}