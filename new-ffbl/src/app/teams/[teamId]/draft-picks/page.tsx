import { prisma } from '@/lib/prisma';
import DraftPicksTable from "@/components/teams/DraftPicksTable";
import { getViewer, isCommish } from '@/server/auth';
import { withPickTradeLocks } from '@/server/trades/lock-view';

export default async function DraftCapitalPage({ params }: { params: Promise<{ teamId: string }> }) {
  const { teamId } = await params;
  const viewer = await getViewer();

  // Fetch all draft picks currently owned by this team
  const [picks, settings] = await Promise.all([
    prisma.draftPick.findMany({
      where: { currentOwnerId: teamId },
      include: { originalOwner: { select: { name: true } } },
      orderBy: [{ year: 'asc' }, { round: 'asc' }],
    }),
    prisma.leagueSettings.findUnique({ where: { id: 1 }, select: { tradeDeadline: true } }),
  ]);
  const now = new Date();

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
      
      {/* Header Area */}
      <div className="flex justify-between items-center border-b border-slate-200 pb-4">
        <div>
          <h2 className="text-2xl font-black text-slate-800 tracking-tight">Draft Picks</h2>
          <p className="text-sm text-slate-500 mt-1">
            Future amateur draft picks currently owned by this franchise.
          </p>
        </div>
      </div>

      <DraftPicksTable
        picks={await withPickTradeLocks(picks, viewer, now)}
        viewerTeamId={viewer?.teamId ?? null}
        deadlinePassed={Boolean(settings?.tradeDeadline && now > settings.tradeDeadline)}
        isCommish={isCommish(viewer)}
      />
      
    </div>
  );
}
