// src/components/trades/TradeActionButtons.tsx
"use client";

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import CorrespondingMovesModal from './CorrespondingMovesModal';
import { checkNeedsCorrespondingMoves } from '@/lib/trade-utils';
import Link from 'next/link';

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

  // Intercept the approval click to check roster limits first
  const handleApproveClick = async () => {
    if (!window.confirm(`Are you sure you want to approve this trade?`)) return;
    
    setIsLoading(true);
    const needsMoves = await checkNeedsCorrespondingMoves(teamId, tradeAssets, settings);
    
    if (needsMoves) {
      setIsLoading(false);
      setIsModalOpen(true); // Open the modal to force drops
    } else {
      executeApproval(null); // Roster is fine, execute instantly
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
            alert("Vote recorded! Waiting on other managers.");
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
      />
    </>
  );
}