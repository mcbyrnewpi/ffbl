// src/components/trades/TradeActionButtons.tsx
// Counter, decline and cancel for a pending trade. Approving, and changing your moves on a held
// trade, happen in the trade page's Your moves section (AcceptMovesSection), so you see your
// roster after the trade first; elsewhere, such as the trades list, these link to it.
"use client";

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { AlertTriangle } from 'lucide-react';
import { heldLine } from '@/server/trades/held-view';

interface Props {
  tradeId: string;
  isInitiator: boolean;
  status: string;
  redirectTo?: string;
  hasApproved?: boolean;
  pendingApprovalsCount?: number;
  /** Only a team's primary manager can respond to trades; co-managers see the buttons disabled. */
  isPrimaryManager: boolean;
  /** Every team approved, but it's waiting on a team's moves (see server/trades/held-view.ts). */
  held?: boolean;
  waitingOn?: string[];
  ownStuck?: boolean;
  /** When the stuck team's moves are due, in league time (etMoment). */
  movesBy?: string | null;
  /** This is the trade page: it explains a hold above the trade and has the Your moves section. */
  onTradePage?: boolean;
}

export default function TradeActionButtons({
  tradeId,
  isInitiator,
  status,
  redirectTo,
  hasApproved,
  pendingApprovalsCount,
  isPrimaryManager,
  held = false,
  waitingOn = [],
  ownStuck = false,
  movesBy = null,
  onTradePage = false,
}: Props) {
  const router = useRouter();
  const [isLoading, setIsLoading] = useState(false);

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
  const movesLink = `/trades/${tradeId}#your-moves`;

  const handleDecline = async () => {
    const actionText = isInitiator ? 'cancel' : 'decline';
    if (!window.confirm(`Are you sure you want to ${actionText} this trade?`)) return;

    setIsLoading(true);
    try {
      const res = await fetch('/api/trades/decline', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tradeId }),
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
    if (onTradePage) return null; // the notice above the trade and the Your moves section cover it
    if (!ownStuck) {
      return (
        <span role="status" className="text-sm font-bold text-amber-800 bg-amber-50 border border-amber-200 px-3 py-1.5 rounded-lg">
          {heldLine({ waitingOn, ownStuck })}
        </span>
      );
    }
    return (
      <div className="flex flex-col items-stretch sm:items-end gap-2 max-w-md">
        <p role="status" className="flex items-start gap-1.5 text-sm font-bold text-slate-800 bg-amber-50 border border-amber-200 px-3 py-2 rounded-lg">
          <AlertTriangle size={16} aria-hidden="true" className="shrink-0 mt-0.5 text-amber-600" />
          <span>{heldLine({ waitingOn, ownStuck })}</span>
        </p>
        <Link href={movesLink} className="px-6 py-2 bg-green-600 hover:bg-green-700 text-white text-sm font-bold rounded-lg transition-colors text-center">
          Update your moves
        </Link>
        {movesBy && <span className="text-xs text-slate-600 text-center sm:text-right">by {movesBy}</span>}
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

  // UI for someone who needs to respond. On the trade page these sit beside Approve, at the
  // bottom of the Your moves section, as secondary buttons (owner, 2026-12-23); the section
  // already says why a co-manager can't act.
  if (onTradePage) {
    const secondary = 'flex h-11 flex-1 sm:flex-none items-center justify-center rounded-lg border bg-white px-5 text-sm font-semibold transition-colors';
    return (
      <>
        {blocked ? (
          <span aria-disabled="true" className={`${secondary} border-slate-200 text-slate-400 cursor-not-allowed`}>
            Counter offer
          </span>
        ) : (
          <Link href={`/trades/build?counter=${tradeId}`} className={`${secondary} border-slate-300 text-slate-800 hover:bg-slate-50`}>
            Counter offer
          </Link>
        )}
        <button onClick={handleDecline} disabled={isLoading || blocked} className={`${secondary} border-red-200 text-red-700 enabled:hover:bg-red-50 ${disabledStyle}`}>
          {isLoading ? 'Declining…' : 'Decline'}
        </button>
      </>
    );
  }

  return (
    <>
      <Link href={movesLink} className="px-6 py-2 bg-green-600 hover:bg-green-700 text-white text-sm font-bold rounded-lg transition-colors flex items-center justify-center">
        Review offer
      </Link>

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
    </>
  );
}
