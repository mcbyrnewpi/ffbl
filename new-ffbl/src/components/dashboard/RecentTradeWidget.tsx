// src/components/dashboard/RecentTradeWidget.tsx
import AiText from '@/components/ui/AiText';
import { prisma } from '@/lib/prisma';
import { Bot } from 'lucide-react';
import Link from 'next/link';
import { readAnalysis, type TakeKey } from '@/server/ai/analysis';

const TAKE_NAMES: { key: TakeKey; name: string }[] = [
  { key: 'stathead', name: 'Stats Guy' },
  { key: 'scout', name: 'Dynasty Guy' },
  { key: 'familyGuy', name: 'Family Guy' },
  { key: 'seinfeld', name: 'The Comedian' },
];

export default async function RecentTradeWidget() {
  const trade = await prisma.trade.findFirst({
    where: { status: 'PROCESSED' },
    orderBy: { updatedAt: 'desc' },
    include: {
      assets: { include: { fromTeam: true } }
    }
  });

  // A random one of the trade's takes; none yet (or none came through), no widget.
  const takes = readAnalysis(trade?.aiAnalysis)?.takes ?? {};
  const available = TAKE_NAMES.filter((t) => takes[t.key]);
  if (!trade || available.length === 0) return null;
  const pick = available[Math.floor(Math.random() * available.length)];
  const snippet = takes[pick.key];
  const personaName = pick.name;

  const teamsInvolved = Array.from(new Set(trade.assets.map(a => a.fromTeam.name)));

  return (
    <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden flex flex-col">
      <div className="px-6 py-4 bg-slate-50 border-b border-slate-100 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Bot size={16} className="text-emerald-500" />
          <h2 className="font-black text-slate-900 uppercase tracking-tight">Trade Analysis</h2>
        </div>
        <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest bg-white border border-slate-200 px-2 py-1 rounded">
          {personaName}'s Take
        </span>
      </div>
      
      <div className="p-6">
        <div className="mb-4 border-b border-slate-100 pb-4">
          <p className="text-[10px] font-black text-emerald-600 uppercase tracking-widest mb-1.5">Recent Blockbuster</p>
          <h3 className="font-bold text-lg leading-tight text-slate-900">
            {teamsInvolved.slice(0, 2).join(' & ')} {teamsInvolved.length > 2 && `& ${teamsInvolved.length - 2} others`} strike a deal
          </h3>
        </div>
        
        <div className="relative pt-2">
          <div className="absolute -left-2 top-0 text-4xl text-slate-200 font-serif leading-none">"</div>
          
          <AiText text={snippet} className="text-sm text-slate-600 font-medium leading-relaxed pl-5 pr-2 relative z-10" />
        </div>
        
        <div className="mt-6">
          <Link href={`/trades/${trade.id}`} className="block w-full py-2.5 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg text-center text-xs font-bold text-slate-600 hover:text-slate-900 transition-all shadow-sm">
            View Full Deal Details
          </Link>
        </div>
      </div>
    </div>
  );
}