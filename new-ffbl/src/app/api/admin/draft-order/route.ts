// src/app/api/admin/draft-order/route.ts
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { requireCommish } from '@/server/auth';
import { badRequest, parseBody, route } from '@/server/http';

const DraftOrderBody = z.object({
  year: z.coerce.number().int().min(2000).max(2100),
  orderedTeamIds: z.array(z.string().min(1)).min(1).max(64),
});

export const PATCH = route(async (req: Request) => {
  await requireCommish();
  const { year, orderedTeamIds } = await parseBody(req, DraftOrderBody);

  // The order must name every team exactly once, or pick numbers collide (PLAN API8).
  const teams = await prisma.team.findMany({ select: { id: true } });
  const allTeamIds = new Set(teams.map((t) => t.id));
  const submitted = new Set(orderedTeamIds);
  const coversEveryTeam =
    submitted.size === orderedTeamIds.length &&
    submitted.size === allTeamIds.size &&
    orderedTeamIds.every((id) => allTeamIds.has(id));
  if (!coversEveryTeam) {
    throw badRequest(`The draft order must list all ${allTeamIds.size} teams exactly once.`);
  }

  // The order is linear: the original owner's slot sets the pick number in every
  // round, whoever owns the pick now. With 16 teams, 3rd overall picks 3, 19, 35, ...
  // Every round the year has picks for is numbered, however many there are (PLAN DB4).
  const totalTeams = orderedTeamIds.length;
  const slot = new Map(orderedTeamIds.map((id, i) => [id, i + 1]));
  const picks = await prisma.draftPick.findMany({ where: { year }, select: { id: true, round: true, originalOwnerId: true } });
  const updates = picks.map((pick) =>
    prisma.draftPick.update({ where: { id: pick.id }, data: { pickNumber: (pick.round - 1) * totalTeams + slot.get(pick.originalOwnerId)! } }),
  );

  await prisma.$transaction(updates);
  return NextResponse.json({ message: 'Draft order locked in successfully.' });
});
