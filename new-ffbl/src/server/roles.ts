// Roles, apart from server/auth so pure code (and its unit tests) can check them without
// loading the session and database modules.
import type { Role } from '@prisma/client';

const COMMISH_ROLES: readonly Role[] = ['ADMIN', 'COMMISH'];

export const isCommish = (viewer: { role: Role } | null): boolean => viewer !== null && COMMISH_ROLES.includes(viewer.role);

/** A team's manager or the commissioner: someone in the league, not just signed in (fans come later, 6c). */
export const isLeagueMember = (viewer: { role: Role; teamId: string | null } | null): boolean => viewer !== null && (viewer.teamId !== null || isCommish(viewer));

/** Managers' email addresses: the commissioner, and a team's own managers on the team edit page (PLAN S8). */
export const canSeeManagerEmails = (viewer: { role: Role; teamId: string | null } | null, teamId: string): boolean =>
  viewer !== null && (isCommish(viewer) || viewer.teamId === teamId);
