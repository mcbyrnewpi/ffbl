// src/app/teams/[id]/minors/page.tsx
import { prisma } from '@/lib/prisma';
import FarmSystem from '@/components/teams/FarmSystem';
import { getViewer } from '@/server/auth';
import { withTradeLocks } from '@/server/trades/lock-view';
import { checkLevelEligibility } from '@/server/roster/eligibility';
import { eligibilityFactsFromPlayer } from '@/server/roster/stats';

export default async function MinorsPage(props: { params: Promise<{ teamId: string }> }) {
  const { teamId } = await props.params;

  // 1. Get session to determine if it's the user's team
  const viewer = await getViewer();
  const myTeamId = viewer?.teamId ?? null;

  const team = await prisma.team.findUnique({
    where: { id: teamId },
    select: {
      id: true,
      aaaAffiliateName: true,
      aaaLogoUrl: true,
      aaAffiliateName: true,
      aaLogoUrl: true,
      aAffiliateName: true,
      aLogoUrl: true,
      players: {
        where: { 
          level: { in: ['AAA', 'AA', 'A'] },
          status: 'ACTIVE' 
        },
        include: { 
          positions: true,
          prospectRankings: true,
          team: true
        },
        orderBy: { lastName: 'asc' }
      }
    }
  });

  if (!team) return null;

  // Run the bouncer on every player and attach any violations
  const now = new Date();
  const playersWithViolations = (await withTradeLocks(team.players, viewer)).map(player => {
    // We know they are in the minors based on the Prisma query above
    const check = checkLevelEligibility(eligibilityFactsFromPlayer(player), player.level || 'A', now);
    return {
      ...player,
      violation: check.ok ? null : check.reason // null if good, string if illegal
    };
  });

  const updatedTeam = { 
    ...team, 
    players: playersWithViolations 
  };

  return <FarmSystem team={updatedTeam} isMyTeam={myTeamId === teamId} />; 
}