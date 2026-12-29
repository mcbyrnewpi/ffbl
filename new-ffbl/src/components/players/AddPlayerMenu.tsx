// src/components/players/AddPlayerMenu.tsx
"use client";

import { useState } from 'react';
import { ChevronDown, Lock } from 'lucide-react';
import LevelMenuItems, { useLevelOptions } from '@/components/roster/LevelMenuItems';
import MenuPanel from '@/components/roster/MenuPanel';
import { useMlbLink } from '@/components/roster/useMlbLink';
import { legalLevels } from '@/lib/roster-menu';
import { useAddsClosed } from '@/components/roster/useAddsClosed';
import { useAddTeam } from '@/components/roster/useAddTeam';
import { ADDS_CLOSED_MESSAGE } from '@/server/season/state';

/** Where the add goes: the viewer's team, or in Commish Mode the team picked in the menu (5c.1). */
export type AddTarget = { teamId: string; teamName: string | null; isMine: boolean };

interface AddPlayerMenuProps {
  player: { id: string; mlbId?: number | null };
  onAdd: (level: string, target: AddTarget) => void;
  isAdding: boolean;
}

/** "added to your AA roster" or, for another team in Commish Mode, "added to Bullet Club at AA". */
export const addedTo = (target: AddTarget, level: string) => (target.isMine || !target.teamName ? `added to your ${level} roster` : `added to ${target.teamName} at ${level}`);

export default function AddPlayerMenu({ player, onAdd, isAdding }: AddPlayerMenuProps) {
  const [isOpen, setIsOpen] = useState(false);
  const { options, isLoading } = useLevelOptions(player.id, isOpen);
  // Reopen with his real levels once he's linked.
  const { needsLink, openLink, linkModal } = useMlbLink(player, () => setIsOpen(true));
  const closed = useAddsClosed();
  const { teamId, teamName, isMine, picker } = useAddTeam();

  if (closed) {
    return (
      <div className="flex-1">
        <button type="button" disabled className="w-full bg-slate-100 text-slate-500 border border-slate-200 text-sm font-bold py-2.5 px-4 rounded-lg flex items-center justify-center gap-2 cursor-not-allowed">
          <Lock size={14} aria-hidden="true" /> Adds closed
        </button>
        <p className="mt-1 text-xs text-slate-500">{ADDS_CLOSED_MESSAGE}</p>
      </div>
    );
  }

  return (
    <div className="relative flex-1">
      <button
        onClick={(e) => { e.stopPropagation(); setIsOpen(!isOpen); }}
        disabled={isAdding}
        className="w-full bg-green-600 hover:bg-green-700 text-white text-sm font-bold py-2.5 px-4 rounded-lg shadow-sm transition-colors flex items-center justify-center gap-2"
      >
        {isAdding ? 'Adding...' : 'Add'}
        <ChevronDown size={14} className={`transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`} />
      </button>

      {/* Opens upwards so it isn't cut off by the bottom of the screen */}
      {isOpen && (
        <MenuPanel align="left" dropUp onClose={() => setIsOpen(false)}>
          {picker}
          <div className="px-3 py-1.5 text-[10px] font-black uppercase text-slate-400 tracking-wider bg-slate-50 border-b border-slate-100">
            Select Level
          </div>
          
          <LevelMenuItems
            levels={legalLevels(options)}
            isLoading={isLoading}
            label={(level) => level}
            onChoose={(level) => { setIsOpen(false); if (teamId) onAdd(level, { teamId, teamName, isMine }); }}
            onLink={needsLink ? () => { setIsOpen(false); openLink(); } : undefined}
          />
        </MenuPanel>
      )}
      {linkModal}
    </div>
  );
}