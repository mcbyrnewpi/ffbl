// A client component: the link stops its click reaching the row behind it.
"use client";

import Link from 'next/link';
import { ChevronRight, Lock } from 'lucide-react';

/**
 * Shown in place of a player's actions while a live trade holds him. Links to the trade
 * when `tradeId` is set, which the server does only for viewers allowed to open it.
 */
export default function TradeProposedBadge({ tradeId, className = '' }: { tradeId?: string | null; className?: string }) {
  const base = `flex items-center justify-center gap-1.5 px-2 font-bold border border-slate-200 bg-slate-100 text-slate-600 ${className}`;
  const label = (
    <>
      <Lock size={14} aria-hidden="true" className="shrink-0" /> Trade proposed
    </>
  );

  if (!tradeId) return <div className={base}>{label}</div>;
  return (
    <Link
      href={`/trades/${tradeId}`}
      onClick={(e) => e.stopPropagation()}
      title="View the trade"
      className={`${base} transition-colors hover:bg-white hover:text-blue-600`}
    >
      {label} <ChevronRight size={14} aria-hidden="true" className="shrink-0" />
    </Link>
  );
}
