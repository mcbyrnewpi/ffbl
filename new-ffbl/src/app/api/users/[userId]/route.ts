// src/app/api/users/[userId]/route.ts
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { isCommish, requireCommish, requireSession } from '@/server/auth';
import { badRequest, forbidden, notFound, parseBody, route } from '@/server/http';

type Params = { params: Promise<{ userId: string }> };

const UserActionBody = z.object({
  action: z.enum(['REMOVE_FROM_TEAM', 'TOGGLE_PRIMARY']),
});

// Team membership changes: the commissioner, or the primary manager of the target's team.
export const PATCH = route(async (req: Request, { params }: Params) => {
  const viewer = await requireSession();
  const { userId } = await params;

  const targetUser = await prisma.user.findUnique({ where: { id: userId } });
  if (!targetUser) throw notFound('User not found.');

  const isPrimaryOfTargetTeam =
    viewer.isPrimaryManager && viewer.teamId !== null && viewer.teamId === targetUser.teamId;
  if (!isCommish(viewer) && !isPrimaryOfTargetTeam) {
    throw forbidden('Only the primary manager or the commissioner can change this.');
  }

  const { action } = await parseBody(req, UserActionBody);

  // A team must always have exactly one primary manager: trades route the team's
  // approval to them (PLAN M1, API9).
  if (action === 'REMOVE_FROM_TEAM') {
    if (targetUser.isPrimaryManager) {
      throw badRequest('Make another manager primary before removing this one.');
    }
    await prisma.user.update({
      where: { id: userId },
      data: { teamId: null, isPrimaryManager: false },
    });
    return NextResponse.json({ message: 'User removed from franchise.' });
  }

  // TOGGLE_PRIMARY transfers primary status to the target. Revoking it outright
  // would leave the team with none.
  if (targetUser.isPrimaryManager) {
    throw badRequest('Grant primary status to another manager instead; a team needs one.');
  }
  if (!targetUser.teamId) throw badRequest('This user is not on a team.');

  await prisma.$transaction([
    prisma.user.updateMany({
      where: { teamId: targetUser.teamId, isPrimaryManager: true },
      data: { isPrimaryManager: false },
    }),
    prisma.user.update({ where: { id: userId }, data: { isPrimaryManager: true } }),
  ]);
  return NextResponse.json({ message: 'Primary status transferred.' });
});

export const DELETE = route(async (_req: Request, { params }: Params) => {
  await requireCommish();
  const { userId } = await params;

  const targetUser = await prisma.user.findUnique({ where: { id: userId }, select: { isPrimaryManager: true } });
  if (!targetUser) throw notFound('User not found.');
  if (targetUser.isPrimaryManager) {
    throw badRequest('Make another manager primary before deleting this one.');
  }

  await prisma.user.delete({ where: { id: userId } });
  return NextResponse.json({ message: 'User permanently deleted.' });
});
