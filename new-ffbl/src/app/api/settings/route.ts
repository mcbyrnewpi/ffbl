// src/app/api/settings/route.ts
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getServerSession } from "next-auth";
import { authOptions } from '@/server/auth-options';
import { ensureSeason, loadLeagueState } from '@/server/season/load';

export async function GET() {
  try {
    // We assume there's always one master settings row with id: 1
    let settings = await prisma.leagueSettings.findUnique({
      where: { id: 1 },
    });

    if (!settings) {
      // 🛠️ The Self-Healing DB: If the row doesn't exist, create it with your FFBL defaults!
      settings = await prisma.leagueSettings.create({
        data: {
          id: 1,
          enforceRosterLimits: true,
          mlbLimit: 25,
          aaaLimit: 6,
          aaLimit: 6,
          aLimit: 6,
          ilLimit: 5,
          naLimit: 2
        }
      });
    }

    // League state comes from the active season (server/season/state.ts). The old columns stay
    // out of the response so nothing reads them by mistake.
    const league = await loadLeagueState();
    const { currentSeason: _currentSeason, ...rest } = settings;
    void _currentSeason;
    return NextResponse.json(
      { ...rest, activeSeason: league.activeSeason, phase: league.phase, draftYear: league.draftYear, standingsYear: league.standingsYear, tradeDeadline: league.tradeDeadline },
      { status: 200 },
    );
  } catch (error) {
    console.error("Error fetching league settings:", error);
    return NextResponse.json(
      { error: "Failed to fetch league settings." },
      { status: 500 }
    );
  }
}

export async function PATCH(request: Request) {
  try {
    const session = await getServerSession(authOptions);
    const userRole = (session?.user as any)?.role;

    // 🛡️ Protect: Commish or Admin only
    if (!session?.user || (userRole !== "COMMISH" && userRole !== "ADMIN")) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    
    // Build the update payload dynamically. 
    // This allows partial updates (like just hitting "Start Draft") without overriding roster limits to NaN.
    const updateData: any = {};

    // The trade deadline belongs to the active season. Before the 5b.1 backfill there's no active
    // season yet, so it still goes to the old column.
    const current = await prisma.leagueSettings.findUnique({ where: { id: 1 }, select: { activeSeason: true } });
    if (body.activeSeason !== undefined && current?.activeSeason != null) {
      // Once set, the year moves only with End season, which runs its checklist and creates picks.
      if (parseInt(body.activeSeason) !== current.activeSeason) {
        return NextResponse.json({ error: "End season in League status moves the league to the next year." }, { status: 409 });
      }
    } else if (body.activeSeason !== undefined) {
      // A new database, before the first season is set (RUNBOOK 6c).
      const year = parseInt(body.activeSeason);
      if (!(year >= 2000 && year <= 2100)) return NextResponse.json({ error: "Choose a season year." }, { status: 400 });
      await ensureSeason(prisma, year);
      updateData.activeSeason = year;
    }
    const seasonYear = updateData.activeSeason ?? current?.activeSeason ?? null;
    if (body.tradeDeadline !== undefined) {
      const deadline = body.tradeDeadline ? new Date(body.tradeDeadline) : null;
      if (seasonYear === null) updateData.tradeDeadline = deadline;
      else await prisma.season.update({ where: { year: seasonYear }, data: { tradeDeadline: deadline } });
    }
    
    if (body.enforceRosterLimits !== undefined) updateData.enforceRosterLimits = Boolean(body.enforceRosterLimits);
    if (body.isDraftOpen !== undefined) updateData.isDraftOpen = Boolean(body.isDraftOpen);
    if (body.draftRounds !== undefined) {
      const rounds = parseInt(body.draftRounds);
      if (!(rounds >= 1 && rounds <= 20)) return NextResponse.json({ error: "Draft rounds must be between 1 and 20." }, { status: 400 });
      updateData.draftRounds = rounds;
    }

    if (body.offseasonRosterCap !== undefined) {
      const cap = parseInt(body.offseasonRosterCap);
      if (!(cap >= 1 && cap <= 100)) return NextResponse.json({ error: "The offseason roster cap must be between 1 and 100." }, { status: 400 });
      updateData.offseasonRosterCap = cap;
    }

    if (body.futureDraftYears !== undefined) {
      const years = parseInt(body.futureDraftYears);
      if (!(years >= 0 && years <= 5)) return NextResponse.json({ error: "Future draft years must be between 0 and 5." }, { status: 400 });
      updateData.futureDraftYears = years;
    }

    for (const field of ['playoffTeams', 'consolationTeams'] as const) {
      if (body[field] === undefined) continue;
      const teams = parseInt(body[field]);
      if (!(teams >= 0 && teams <= 32)) return NextResponse.json({ error: "Playoff and consolation teams must be between 0 and 32." }, { status: 400 });
      updateData[field] = teams;
    }

    // Roster Limits
    if (body.mlbLimit !== undefined) updateData.mlbLimit = parseInt(body.mlbLimit);
    if (body.aaaLimit !== undefined) updateData.aaaLimit = parseInt(body.aaaLimit);
    if (body.aaLimit !== undefined) updateData.aaLimit = parseInt(body.aaLimit);
    if (body.aLimit !== undefined) updateData.aLimit = parseInt(body.aLimit);
    if (body.ilLimit !== undefined) updateData.ilLimit = parseInt(body.ilLimit);
    if (body.naLimit !== undefined) updateData.naLimit = parseInt(body.naLimit);

    const updatedSettings = await prisma.leagueSettings.update({
      where: { id: 1 },
      data: updateData,
    });

    return NextResponse.json(updatedSettings);
  } catch (error) {
    console.error("Failed to update settings:", error);
    return NextResponse.json({ error: "Failed to update settings" }, { status: 500 });
  }
}