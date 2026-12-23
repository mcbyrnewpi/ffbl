// Roles, apart from server/auth so pure code (and its unit tests) can check them without
// loading the session and database modules.
import type { Role } from '@prisma/client';

const COMMISH_ROLES: readonly Role[] = ['ADMIN', 'COMMISH'];

export const isCommish = (viewer: { role: Role } | null): boolean => viewer !== null && COMMISH_ROLES.includes(viewer.role);
