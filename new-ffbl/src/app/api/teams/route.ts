// GET /api/teams: every team with its managers. Emails go only to the commissioner and the
// team's own managers (PLAN S8): the team edit page needs them, nobody else does.
import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getViewer } from '@/server/auth';
import { canSeeManagerEmails } from '@/server/roles';

export async function GET() {
  try {
    const [viewer, teams] = await Promise.all([
      getViewer(),
      prisma.team.findMany({
        include: {
          managers: {
            select: { id: true, name: true, email: true, role: true, isPrimaryManager: true },
            orderBy: { createdAt: 'asc' },
          },
        },
        orderBy: { name: 'asc' },
      }),
    ]);

    return NextResponse.json(
      teams.map((team) => {
        if (canSeeManagerEmails(viewer, team.id)) return team;
        return { ...team, managers: team.managers.map((m) => ({ id: m.id, name: m.name, role: m.role, isPrimaryManager: m.isPrimaryManager })) };
      }),
    );
  } catch (error) {
    console.error('Failed to fetch teams:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
