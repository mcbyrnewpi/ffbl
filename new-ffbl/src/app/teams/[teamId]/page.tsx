// src/app/teams/[teamId]/page.tsx
import { prisma } from '@/lib/prisma';
import GlobalRosterContainer from '@/components/teams/GlobalRosterContainer';
import { getViewer } from '@/server/auth';
import { withTradeLocks } from '@/server/trades/lock-view';

export default async function TeamPage({ params }: { params: Promise<{ teamId: string }> }) {
  const { teamId } = await params;
  
  // 1. Get the current user's session
  const viewer = await getViewer();
  const myTeamId = viewer?.teamId ?? null;

  const team = await prisma.team.findUnique({
    where: { id: teamId },
    include: {
      players: { 
        include: { 
          positions: true, 
          prospectRankings: true, 
          team: true
        }, 
        orderBy: [{ level: 'desc' }, { lastName: 'asc' }] 
      }
    }
  });

  if (!team) return null;

  const players = await withTradeLocks(team.players, viewer);
  const mlbActive = players.filter(p => p.level === 'MLB' && p.status === 'ACTIVE');
  const naList = players.filter(p => p.status === 'NA');
  const injuredList = players.filter(p => p.status !== 'ACTIVE' && p.status !== 'NA');

  return (
    <div className="animate-in fade-in duration-500">
      <GlobalRosterContainer 
        mlbActive={mlbActive} 
        naList={naList} 
        injuredList={injuredList} 
        isMyTeam={myTeamId === teamId}
        teamId={team.id}            
        lastStatSync={team.lastStatSync}
      />
    </div>
  );
}