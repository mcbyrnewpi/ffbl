// The trade builder. Links into it: a player's or pick's Trade button (?addPlayer, ?addPick,
// ?partner) and Counter on a trade (?counter). The data is small on purpose: see
// server/trades/builder-data.
import Link from 'next/link';
import TradeBuilder from '@/components/trades/builder/TradeBuilder';
import { getViewer } from '@/server/auth';
import { loadBuilderData } from '@/server/trades/builder-data';

export default async function TradeBuildPage({
  searchParams,
}: {
  searchParams: Promise<{ counter?: string; addPlayer?: string; addPick?: string; partner?: string }>;
}) {
  const params = await searchParams;
  const viewer = await getViewer();
  const data = viewer?.teamId ? await loadBuilderData(viewer, { counterTradeId: params.counter }) : null;
  const isCounter = Boolean(data?.counter);

  return (
    <div className="mx-auto h-full max-w-7xl p-4 md:p-8">
      <div className="mb-4">
        <h1 className="text-3xl font-bold tracking-tight text-slate-900">{isCounter ? 'Counter-offer' : 'Build a trade'}</h1>
        <p className="mt-1 text-sm text-slate-500">
          {isCounter ? 'Change the assets, then review and send your counter-offer.' : 'Add players and picks from any team, and see every roster after the trade.'}
        </p>
      </div>

      {data && viewer?.teamId ? (
        <TradeBuilder
          {...data}
          viewerTeamId={viewer.teamId}
          canPropose={viewer.isPrimaryManager}
          start={{ addPlayerId: params.addPlayer, addPickId: params.addPick, partnerTeamId: params.partner }}
        />
      ) : (
        <p className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-700">
          {viewer ? 'Only team managers can build trades.' : 'Sign in as a team manager to build a trade.'}{' '}
          <Link href="/trades" className="font-medium text-blue-700 hover:underline">
            See recent trades
          </Link>
        </p>
      )}
    </div>
  );
}
