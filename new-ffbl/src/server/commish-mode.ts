// Reading commissioner mode on the server (see lib/commish-mode.ts). For deciding what a page
// shows only; permission checks keep using isCommish.
import type { Role } from '@prisma/client';
import { cookies } from 'next/headers';
import { COMMISH_MODE_COOKIE, commishModeFrom } from '@/lib/commish-mode';
import { isCommish } from './roles';

export async function commishModeOn(): Promise<boolean> {
  return commishModeFrom((await cookies()).get(COMMISH_MODE_COOKIE)?.value);
}

/** Whether to show this viewer the commissioner's controls on this page. */
export async function actsAsCommish(viewer: { role: Role } | null): Promise<boolean> {
  return isCommish(viewer) && (await commishModeOn());
}
