// src/app/api/admin/standings/route.ts
// A season's standings for the Commish Center: GET loads them, PATCH saves them (commissioner
// only; the rules are in server/season/standings.ts).
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireCommish } from '@/server/auth';
import { parseBody, route } from '@/server/http';
import { loadLeagueState } from '@/server/season/load';
import { loadDivisions } from '@/server/season/divisions-save';
import { saveStandings } from '@/server/season/standings-save';

export const GET = route(async (req: Request) => {
  const queryYear = Number(new URL(req.url).searchParams.get('year'));
  const year = Number.isInteger(queryYear) && queryYear > 0 ? queryYear : (await loadLeagueState()).standingsYear;
  const [standings, divisions] = await Promise.all([prisma.seasonStanding.findMany({ where: { year }, orderBy: { regularSeasonRank: 'asc' } }), loadDivisions(year)]);
  return NextResponse.json({ standings, year, divisions });
});

const count = z.coerce.number().int().min(0).max(500);
const rank = z.coerce.number().int().nullable();
const Body = z.object({
  year: z.coerce.number().int().min(2000).max(2100),
  standings: z
    .array(
      z.object({
        teamId: z.string().min(1),
        teamName: z.string().min(1),
        division: z.string().max(60).nullable().default(null),
        wins: count,
        losses: count,
        ties: count,
        regularSeasonRank: rank,
        finalRank: rank,
        isPlayoffTeam: z.boolean().default(false),
      }),
    )
    .min(1)
    .max(64),
});

export const PATCH = route(async (req: Request) => {
  const viewer = await requireCommish();
  const { year, standings } = await parseBody(req, Body);
  await saveStandings(viewer, { year, rows: standings });
  return NextResponse.json({ message: 'Standings saved.' });
});
