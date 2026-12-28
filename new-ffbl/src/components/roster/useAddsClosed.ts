// Whether this viewer can't add free agents right now (after the compliance date, 5b). The server
// refuses the add anyway; this lets the menus say why up front instead of failing on click.
'use client';

import { useEffect, useState } from 'react';
import { useSession } from 'next-auth/react';
import type { Role, SeasonPhase } from '@prisma/client';
import { isCommish } from '@/server/roles';
import { addsClosed } from '@/server/season/state';

// One request per page: a roster renders a menu per player.
let settingsPromise: Promise<{ phase?: SeasonPhase; tradeDeadline?: string | null }> | null = null;
export const fetchLeagueSettings = () => (settingsPromise ??= fetch('/api/settings').then((res) => res.json()));

export function useAddsClosed(): boolean {
  const { data: session } = useSession();
  const role = (session?.user as { role?: Role } | undefined)?.role;
  const [phase, setPhase] = useState<SeasonPhase | null>(null);
  useEffect(() => {
    fetchLeagueSettings()
      .then((s) => setPhase(s?.phase ?? null))
      .catch(() => setPhase(null));
  }, []);
  return phase !== null && addsClosed(phase) && !(role && isCommish({ role }));
}
