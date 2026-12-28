// Whether this viewer's roster menus are frozen (after the compliance date, 5b). The server
// refuses the moves anyway; this lets the menus say why up front instead of failing on click.
'use client';

import { useEffect, useState } from 'react';
import { useSession } from 'next-auth/react';
import type { Role, SeasonPhase } from '@prisma/client';
import { isCommish } from '@/server/roles';
import { rostersFrozen } from '@/server/season/state';

// One request per page: a roster renders a menu per player.
let settingsPromise: Promise<{ phase?: SeasonPhase; tradeDeadline?: string | null }> | null = null;
export const fetchLeagueSettings = () => (settingsPromise ??= fetch('/api/settings').then((res) => res.json()));

export function useRosterFreeze(): boolean {
  const { data: session } = useSession();
  const role = (session?.user as { role?: Role } | undefined)?.role;
  const [phase, setPhase] = useState<SeasonPhase | null>(null);
  useEffect(() => {
    fetchLeagueSettings()
      .then((s) => setPhase(s?.phase ?? null))
      .catch(() => setPhase(null));
  }, []);
  return phase !== null && rostersFrozen(phase) && !(role && isCommish({ role }));
}
