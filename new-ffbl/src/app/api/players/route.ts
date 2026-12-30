// src/app/api/players/route.ts
import { NextResponse } from 'next/server';
import type { Level, Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { HttpError } from '@/server/http';
import { requireLeagueMember } from '@/server/auth';
import { fetchMlbProfile } from '@/server/mlb/profile';
import { searchPeople } from '@/server/mlb/client';
import { isRetired } from '@/server/mlb/retired';
import { nameWhere } from '@/server/players/search';
import { mlbName, searchKey } from '@/server/mlb/names';


export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const query = searchParams.get('name');
    const level = searchParams.get('level'); 
    const unowned = searchParams.get('unowned') === 'true';
    const searchMlb = searchParams.get('searchMlb') === 'true';
    const position = searchParams.get('position');
    const playerStatus = searchParams.get('status'); 

    // Everything but the name, reused for MLB results that turn out to be ours.
    const filters: Prisma.PlayerWhereInput[] = [
      level ? { level: level as Level } : {},
      unowned ? { teamId: null } : {},
      position ? { positions: { some: { abbrev: position } } } : {},
      playerStatus === 'RETIRED' ? { status: 'RETIRED' } : playerStatus === 'ACTIVE' ? { status: { not: 'RETIRED' } } : {},
    ];
    const include = {
      positions: true,
      team: { select: { name: true, logoUrl: true } },
      prospectRankings: true,
      hallOfFame: { include: { team: { select: { name: true, logoUrl: true } } } }
    };

    // 1. Search Local Database
    const localPlayers = await prisma.player.findMany({
      where: { AND: [nameWhere(query), ...filters] },
      include,
      take: 50, 
      orderBy: { lastName: 'asc' }
    });

    // 2. Search MLB API
    let externalPlayers: any[] = [];

    if (searchMlb && query && query.length >= 3) { 
      try {
        const people: any[] = await searchPeople(query);
        // Anyone MLB returns who is already in our database is never offered as new: importing
        // him again fails (mlbId is unique). If he passes the filters (e.g. a free agent in the
        // draft search) he's offered as our player, even when our spelling of his name differs.
        const ids = people.map((p) => p.id).filter((id): id is number => typeof id === 'number');
        const known = ids.length ? await prisma.player.findMany({ where: { mlbId: { in: ids } }, select: { mlbId: true } }) : [];
        const knownIds = new Set(known.map((p) => p.mlbId));
        const shownIds = new Set(localPlayers.map((p) => p.id));
        if (knownIds.size) {
          const ours = await prisma.player.findMany({ where: { AND: [{ mlbId: { in: [...knownIds] as number[] } }, ...filters] }, include });
          localPlayers.push(...ours.filter((p) => !shownIds.has(p.id)));
        }
        const now = new Date();

        externalPlayers = people
          .filter((p: any) => !knownIds.has(p.id)) 
          .map((p: any) => {
            
            const retired = isRetired(p, now);

            return {
              id: `ext-${p.id}`, 
              mlbId: p.id,
              firstName: p.useName || p.firstName || "Unknown",
              lastName: p.lastName || "Unknown",
              isExternal: true, 
              teamId: null,
              team: null,
              positions: [], 
              status: retired ? 'RETIRED' : 'ACTIVE',
              mlbRawData: p 
            };
          });

        if (playerStatus === 'RETIRED') {
          externalPlayers = externalPlayers.filter(p => p.status === 'RETIRED');
        } else if (playerStatus === 'ACTIVE') {
          externalPlayers = externalPlayers.filter(p => p.status !== 'RETIRED');
        }
      } catch (apiError) {
        console.error("MLB API Error during Omni-Search:", apiError);
      }
    }

    // 3. Merge and Return
    const combinedResults = [...localPlayers, ...externalPlayers];

    return NextResponse.json(combinedResults);

  } catch (error) {
    console.error("Player Search Error:", error);
    return NextResponse.json({ error: "Search failed" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    // Adding a player from the MLB search writes the database: league members only (PLAN S5).
    await requireLeagueMember();
    const body = await request.json();
    // We still accept frontend status as a fallback, but we will calculate it to be safe
    const { mlbId, firstName, lastName, status: frontendStatus } = body; 

    if (!mlbId || !firstName || !lastName) {
      return NextResponse.json({ error: "Missing required fields" }, { status: 400 });
    }

    // Deep Hydration fetch (now including transactions)
    const richMlbRawData = await fetchMlbProfile(Number(mlbId));

    const rawBirthDate = richMlbRawData?.birthDate; 
    const birthdate = rawBirthDate ? new Date(rawBirthDate) : null;

    const mlbPosCode = richMlbRawData?.primaryPosition?.code;
    let posAbbrev = richMlbRawData?.primaryPosition?.abbreviation;
    let rawPosName = richMlbRawData?.primaryPosition?.name || posAbbrev;

    // 🌟 THE OF INTERCEPTOR: Map specific outfield spots to the universal FFBL 'OF'
    if (['LF', 'CF', 'RF'].includes(posAbbrev)) {
      posAbbrev = 'OF';
      rawPosName = 'Outfielder';
    }

    const positionData = posAbbrev ? {
      positions: {
        connectOrCreate: {
          where: { abbrev: posAbbrev },
          create: { 
            abbrev: posAbbrev, 
            mlbCode: mlbPosCode,
            name: rawPosName 
          }
        }
      }
    } : {};

    // MLB's data decides, by the shared rules (server/mlb/retired.ts).
    const retired = isRetired(richMlbRawData, new Date());

    // Final check: If our backend caught the retirement, OR the frontend passed it, mark as retired.
    const finalStatus = retired || frontendStatus === 'RETIRED' ? 'RETIRED' : 'ACTIVE';

    const newPlayer = await prisma.player.create({
      data: {
        mlbId: Number(mlbId),
        // MLB's name when the profile has one (names follow MLB, owner 2026-12-30).
        ...(mlbName(richMlbRawData) ?? { firstName, lastName, searchName: searchKey(firstName, lastName) }),
        birthdate,
        mlbRawData: richMlbRawData, 
        status: finalStatus,
        ...positionData
      }
    });

    return NextResponse.json(newPlayer, { status: 201 });

  } catch (error: any) {
    if (error instanceof HttpError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    }
    console.error("Failed to import player:", error);
    
    if (error.code === 'P2002') {
      return NextResponse.json({ error: "Player with this MLB ID is already in the database." }, { status: 409 });
    }
    
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}