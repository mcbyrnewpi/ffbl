// src/app/api/teams/[teamId]/sync-stats/route.ts
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getServerSession } from 'next-auth/next';
import { authOptions } from '@/server/auth-options';
import { fetchPeople, MlbUnavailable, PEOPLE_CHUNK, PROFILE_HYDRATE } from '@/server/mlb/client';

export async function POST(
  request: Request,
  props: { params: Promise<{ teamId: string }> }
) {
  try {
    const { teamId } = await props.params;
    const session = await getServerSession(authOptions);

    // 1. Security: Ensure the user actually owns this team
    if ((session?.user as any)?.teamId !== teamId && (session?.user as any)?.role !== 'ADMIN') {
      return NextResponse.json({ error: "Unauthorized. You can only sync your own team." }, { status: 403 });
    }

    // 2. Fetch the team and all their players with an mlbId
    const team = await prisma.team.findUnique({
      where: { id: teamId },
      include: { players: { where: { mlbId: { not: null } }, select: { id: true, mlbId: true } } }
    });

    if (!team) {
      return NextResponse.json({ error: "Team not found." }, { status: 404 });
    }

    // 3. Enforce the 24-hour limit
    if (team.lastStatSync) {
      const hoursSince = (Date.now() - team.lastStatSync.getTime()) / (1000 * 60 * 60);
      if (hoursSince < 24) {
        const hoursLeft = Math.ceil(24 - hoursSince);
        return NextResponse.json({ error: `Stats are up to date. Please wait ${hoursLeft} hours before syncing again.` }, { status: 429 });
      }
    }

    const mlbIds = team.players.map((p) => p.mlbId as number);
    let updatedCount = 0;

    // 4. Fetch the full profile (the one Player.mlbRawData holds everywhere) in URL-sized chunks.
    for (let i = 0; i < mlbIds.length; i += PEOPLE_CHUNK) {
      let people;
      try {
        people = await fetchPeople(mlbIds.slice(i, i + PEOPLE_CHUNK), PROFILE_HYDRATE);
      } catch (err) {
        if (err instanceof MlbUnavailable) return NextResponse.json({ error: "Couldn't reach MLB. Nothing was changed; try again in a minute." }, { status: 502 });
        throw err;
      }

      // 5. Bulk Update the database
      for (const person of people) {
        await prisma.player.updateMany({
          where: { mlbId: person.id, teamId: teamId }, // Extra safety check
          data: { mlbRawData: person }
        });
        updatedCount++;
      }
    }

    // 6. Lock the sync button for 24 hours
    await prisma.team.update({
      where: { id: teamId },
      data: { lastStatSync: new Date() }
    });

    return NextResponse.json({ success: true, message: `Successfully pulled fresh MLB stats for ${updatedCount} players!` });

  } catch (error) {
    console.error("Team Sync Error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}