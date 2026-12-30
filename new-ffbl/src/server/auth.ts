import { cache } from 'react';
import { getServerSession } from 'next-auth';
import type { Role } from '@prisma/client';
import { authOptions } from '@/server/auth-options';
import { forbidden, unauthorized } from '@/server/http';
import { isCommish, isLeagueMember } from './roles';

export type Viewer = {
  id: string;
  role: Role;
  teamId: string | null;
  isPrimaryManager: boolean;
};

export { isCommish, isLeagueMember } from './roles';

/**
 * The signed-in user, read fresh from the database (via the session callback), or
 * null when signed out. Cached per request, so calling it several times costs one query.
 */
export const getViewer = cache(async (): Promise<Viewer | null> => {
  const session = await getServerSession(authOptions);
  const user = session?.user;
  if (!user?.id) return null;
  return { id: user.id, role: user.role, teamId: user.teamId, isPrimaryManager: user.isPrimaryManager };
});

/** Any signed-in user. Throws 401 when signed out. */
export async function requireSession(): Promise<Viewer> {
  const viewer = await getViewer();
  if (!viewer) throw unauthorized();
  return viewer;
}

/** Commissioner or admin. Throws 401 when signed out, 403 otherwise. */
export async function requireCommish(): Promise<Viewer> {
  const viewer = await requireSession();
  if (!isCommish(viewer)) throw forbidden('Commissioner only.');
  return viewer;
}

/** A team's manager or the commissioner. Throws 401 when signed out, 403 otherwise. */
export async function requireLeagueMember(): Promise<Viewer> {
  const viewer = await requireSession();
  if (!isLeagueMember(viewer)) throw forbidden('Only league managers can do this.');
  return viewer;
}

/**
 * A manager of `teamId`. `primary` additionally requires the team's primary manager.
 * The commissioner passes only when the route opts in with `allowCommish`, so acting
 * on a team's behalf is always a deliberate choice in the route.
 */
export async function requireTeamManager(
  teamId: string,
  opts: { primary?: boolean; allowCommish?: boolean } = {}
): Promise<Viewer> {
  const viewer = await requireSession();
  if (opts.allowCommish && isCommish(viewer)) return viewer;

  const managesTeam = viewer.teamId !== null && viewer.teamId === teamId;
  if (!managesTeam) throw forbidden('You do not manage this team.');
  if (opts.primary && !viewer.isPrimaryManager) throw forbidden('Primary manager only.');
  return viewer;
}

/**
 * Processed trades are public. Anything else (pending, cancelled) is visible only
 * to the teams involved and the commissioner (PLAN API15, open question 11).
 */
export function canViewTrade(
  viewer: Viewer | null,
  trade: { status: string; initiatingTeamId: string; assets: { fromTeamId: string | null; toTeamId: string | null }[] }
): boolean {
  if (trade.status === 'PROCESSED') return true;
  if (!viewer) return false;
  if (isCommish(viewer)) return true;
  if (!viewer.teamId) return false;

  const involved = new Set<string>([trade.initiatingTeamId]);
  for (const a of trade.assets) {
    if (a.fromTeamId) involved.add(a.fromTeamId);
    if (a.toTeamId) involved.add(a.toTeamId);
  }
  return involved.has(viewer.teamId);
}
