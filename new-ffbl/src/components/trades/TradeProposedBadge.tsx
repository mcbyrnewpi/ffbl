// A client component: the link stops its click reaching the row behind it.
"use client";

import Link from 'next/link';
import { ChevronRight, Lock } from 'lucide-react';

/**
 * Shown in place of a player's or pick's actions while a live trade holds it. Links to the
 * trade when `tradeId` is set, which the server does only for viewers allowed to open it.
 * The label is short to fit the action slot of rows and cards; the title says it in full.
 */
export default function TradeProposedBadge({ tradeId, className = '' }: { tradeId?: string | null; className?: string }) {
  const base = `flex items-center justify-center gap-1.5 px-2 font-bold whitespace-nowrap border border-slate-200 bg-slate-100 text-slate-600 ${className}`;
  const label = (
    <>
      <Lock size={14} aria-hidden="true" className="shrink-0" /> In trade
    </>
  );

  if (!tradeId) return <div className={base} title="In a proposed trade">{label}</div>;
  return (
    <Link
      href={`/trades/${tradeId}`}
      onClick={(e) => e.stopPropagation()}
      title="In a proposed trade. View the trade."
      aria-label="In a proposed trade. View the trade."
      className={`${base} transition-colors hover:bg-white hover:text-blue-600`}
    >
      {label} <ChevronRight size={14} aria-hidden="true" className="shrink-0" />
    </Link>
  );
}
