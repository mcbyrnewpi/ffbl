// src/app/api/teams/[teamId]/invite/route.ts
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { sendEmail } from '@/server/email';
import CoManagerInviteEmail from '@/emails/CoManagerInviteEmail';
import { requireTeamManager } from '@/server/auth';
import { badRequest, notFound, parseBody, route } from '@/server/http';

const InviteBody = z.object({
  email: z.email().max(254),
  name: z.string().trim().max(100).optional(),
});

// Only the team's primary manager, or the commissioner, can invite a co-manager.
export const POST = route(async (req: Request, { params }: { params: Promise<{ teamId: string }> }) => {
  const { teamId } = await params;
  const viewer = await requireTeamManager(teamId, { primary: true, allowCommish: true });
  const { email, name } = await parseBody(req, InviteBody);

  const normalizedEmail = email.toLowerCase().trim();

  const team = await prisma.team.findUnique({ where: { id: teamId } });
  if (!team) throw notFound('Team not found.');

  const existingUser = await prisma.user.findUnique({ where: { email: normalizedEmail } });

  if (existingUser) {
    if (existingUser.teamId && existingUser.teamId !== teamId) {
      throw badRequest('This user is already managing another franchise.');
    }
    // Attach them to the team. Their role and primary status are left alone, so an
    // invite can't demote an admin or strip a team's primary manager (PLAN M1).
    if (existingUser.teamId !== teamId) {
      await prisma.user.update({
        where: { id: existingUser.id },
        data: { teamId, isPrimaryManager: false },
      });
    }
  } else {
    // A shell account: the first magic-link sign-in attaches to this record.
    await prisma.user.create({
      data: {
        email: normalizedEmail,
        name: name || normalizedEmail.split('@')[0],
        teamId,
        role: 'OWNER',
        isPrimaryManager: false,
      },
    });
  }

  const inviter = await prisma.user.findUnique({ where: { id: viewer.id }, select: { name: true } });
  const loginUrl = `${process.env.NEXTAUTH_URL}/teams/${teamId}`;

  const sent = await sendEmail('INVITE', {
    to: [normalizedEmail],
    subject: `FFBL Invite: Join the ${team.name}!`,
    react: CoManagerInviteEmail({
      teamName: team.name,
      inviterName: inviter?.name || 'Your League Commissioner',
      inviteeName: name || 'Manager',
      loginUrl,
    }),
  });

  // They're on the team either way; say so if the email didn't go, so someone can tell them.
  if (sent.failed > 0) return NextResponse.json({ message: "Co-manager added, but the invite email wasn't sent. Let them know they can sign in with this address." });
  return NextResponse.json({ message: 'Co-Manager invited successfully!' });
});
