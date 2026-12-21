// src/app/api/rosters/[teamId]/route.ts
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { liveLocks } from '@/server/trades/locks';

export async function GET(
  request: Request,
  { params }: { params: Promise<{ teamId: string }> }
) {
  const { teamId } = await params;

  try {
    const roster = await prisma.team.findUnique({
      where: { id: teamId },
      include: {
        // 1. Fetch all players assigned to this team
        players: {
          include: {
            positions: true, // Show if they are a P, SS, etc.
            team: true,
            prospectRankings: true
          },
          orderBy: [
            { level: 'asc' },   // Group by MLB, then AAA, etc.
            { lastName: 'asc' } // Then alphabetical
          ]
        },
        // 2. Fetch all draft picks CURRENTLY owned by this team
        currentPicks: {
          where: { year: { in: [2027, 2028] } }, // Only the future assets
          orderBy: [
            { year: 'asc' },
            { round: 'asc' }
          ]
        },
        // 3. Fetch the managers
        managers: {
          select: { name: true, role: true }
        }
      }
    });

    if (!roster) {
      return NextResponse.json({ error: "Team not found" }, { status: 404 });
    }

    // Locks come from the live trades: the stored flag stays set after an offer expires.
    // A counter passes the trade it replaces, whose players are free to be used again.
    const exceptTrade = new URL(request.url).searchParams.get('exceptTrade') ?? undefined;
    const locks = await liveLocks(prisma, new Date(), exceptTrade);

    return NextResponse.json({
      ...roster,
      players: roster.players.map((p) => ({ ...p, isTradeLocked: locks.players.has(p.id) })),
      currentPicks: roster.currentPicks.map((k) => ({ ...k, isTradeLocked: locks.picks.has(k.id) })),
    });

  } catch (error) {
    console.error("Roster Fetch Error:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}