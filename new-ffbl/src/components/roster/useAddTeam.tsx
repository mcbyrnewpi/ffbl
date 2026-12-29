// Which team a free-agent add goes to (5c.1). In Commish Mode the add menus get a team picker,
// starting from the commissioner's own team; otherwise it's always the viewer's team.
'use client';

import { useState } from 'react';
import { useSession } from 'next-auth/react';
import { useCommishMode } from '@/components/auth/CommishMode';
import { addTeamId } from '@/lib/commish-mode';

export function useAddTeam() {
  const { data: session } = useSession();
  const myTeamId = (session?.user as { teamId?: string | null } | undefined)?.teamId ?? null;
  const { actsAsCommish, teams } = useCommishMode();
  const [chosen, setChosen] = useState<string | null>(null);
  const teamId = addTeamId({ actsAsCommish, chosen, myTeamId, teams });
  const teamName = teams.find((t) => t.id === teamId)?.name ?? null;

  const picker =
    actsAsCommish && teams.length > 0 ? (
      <label className="block border-b border-slate-100 bg-slate-50 px-3 py-2" onClick={(e) => e.stopPropagation()}>
        <span className="mb-1 block text-xs font-bold text-slate-500">Add to team</span>
        <select
          value={teamId ?? ''}
          onChange={(e) => setChosen(e.target.value)}
          className="min-h-10 w-full rounded-lg border border-slate-300 bg-white px-2 text-sm font-semibold text-slate-800"
        >
          {teams.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
              {t.id === myTeamId ? ' (yours)' : ''}
            </option>
          ))}
        </select>
      </label>
    ) : null;

  /** Whether this viewer can add at all: a team of their own, or Commish Mode. */
  const canAdd = Boolean(teamId);
  return { teamId, teamName, isMine: teamId === myTeamId, picker, canAdd };
}
