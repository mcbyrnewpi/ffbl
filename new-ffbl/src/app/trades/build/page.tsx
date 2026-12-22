// src/app/trades/build/page.tsx
import { prisma } from '@/lib/prisma';
import TradeBuilder from '@/components/trades/TradeBuilder';
import { getViewer } from '@/server/auth';
import { liveLocks } from '@/server/trades/locks';

export default async function TradeBuildPage({ 
  searchParams 
}: { 
  // 1. Add our new expected parameters
  searchParams: Promise<{ counter?: string, addPlayer?: string, addPick?: string, partner?: string }> 
}) {
  const resolvedParams = await searchParams;
  const viewer = await getViewer();
  const counterTradeId = resolvedParams.counter;
  const addPlayerId = resolvedParams.addPlayer; 
  const addPickId = resolvedParams.addPick;
  const partnerTeamId = resolvedParams.partner;

  const counterTrade = counterTradeId
    ? await prisma.trade.findUnique({ where: { id: counterTradeId }, include: { assets: true } })
    : null;

  const teams = await prisma.team.findMany({ orderBy: { name: 'asc' } });
  const allPlayers = await prisma.player.findMany({
    where: { teamId: { not: null } },
    include: { positions: true },
    orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }]
  });
  const allPicks = await prisma.draftPick.findMany({
    where: { playerId: null }, // Used picks can't be traded
    orderBy: [{ year: 'asc' }, { round: 'asc' }]
  });

  // Committed players and picks are shown but can't be added, so nobody builds an offer
  // around one. A counter closes the original, so that trade's own assets stay available.
  const locks = await liveLocks(prisma, new Date(), counterTrade?.id);
  const players = allPlayers.map(p => ({ ...p, isTradeLocked: locks.players.has(p.id) }));
  const picks = allPicks.map(k => ({ ...k, isTradeLocked: locks.picks.has(k.id) }));

  return (
    <div className="p-4 md:p-8 max-w-7xl mx-auto h-full">
      <div className="mb-6">
        <h1 className="text-3xl font-bold text-slate-900">
          {counterTrade ? "Counter Offer" : "The War Room"}
        </h1>
        <p className="text-slate-500 mt-1">
          {counterTrade ? "Adjust the assets below to propose a counter deal." : "Construct and propose your next blockbuster deal."}
        </p>
      </div>
      
      <TradeBuilder 
        initialTeams={teams} 
        initialPlayers={players} 
        initialPicks={picks} 
        initialCounterTrade={counterTrade}
        addPlayerId={addPlayerId} 
        addPickId={addPickId}
        partnerTeamId={partnerTeamId}
        viewerTeamId={viewer?.teamId ?? null}
      />
    </div>
  );
}