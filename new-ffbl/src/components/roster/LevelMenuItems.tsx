// The level rows shared by the roster menus. Mount it when the menu opens: it loads the
// player's level options then, so a page of 40 players doesn't ask for all of them.
"use client";

import { useEffect, useState } from 'react';
import { ArrowDownCircle, ArrowUpCircle, Link as LinkIcon } from 'lucide-react';
import type { Level, LevelOption } from '@/server/roster/eligibility';
import { fetchLevelOptions } from '@/lib/level-options';

/** `options` stays undefined while loading, and when loading failed: menus then offer every level. */
export function useLevelOptions(playerId: string, isOpen: boolean): { options: LevelOption[] | undefined; isLoading: boolean } {
  const [loaded, setLoaded] = useState<{ playerId: string; options: LevelOption[] | undefined } | null>(null);
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    fetchLevelOptions([playerId])
      .then((byId) => byId[playerId])
      .catch((error) => {
        console.error(error);
        return undefined;
      })
      .then((options) => {
        if (!cancelled) setLoaded({ playerId, options });
      });
    return () => {
      cancelled = true;
      // Ask again next time it opens: linking his MLB profile changes the answer.
      setLoaded(null);
    };
  }, [playerId, isOpen]);
  const current = loaded?.playerId === playerId ? loaded : null;
  return { options: current?.options, isLoading: isOpen && !current };
}

interface Props {
  levels: Level[];
  isLoading: boolean;
  label: (level: Level) => string;
  onChoose: (level: Level) => void;
  /** Given when the player has no MLB profile, so his minor league levels can't be checked yet. */
  onLink?: () => void;
}

export default function LevelMenuItems({ levels, isLoading, label, onChoose, onLink }: Props) {
  if (isLoading) return <p className="px-3 py-2 text-sm text-slate-500">Checking levels…</p>;

  const rows = levels.map((level) => {
    const Icon = level === 'MLB' ? ArrowUpCircle : ArrowDownCircle;
    return (
      <button
        key={level}
        onClick={(e) => {
          e.stopPropagation();
          onChoose(level);
        }}
        className="w-full flex items-center gap-2 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50 text-left"
      >
        <Icon size={14} aria-hidden="true" className={`shrink-0 ${level === 'MLB' ? 'text-emerald-500' : 'text-orange-500'}`} />
        {label(level)}
      </button>
    );
  });

  return (
    <>
      {rows}
      {onLink && (
        <button
          onClick={(e) => {
            e.stopPropagation();
            onLink();
          }}
          className="w-full flex items-start gap-2 px-3 py-2 text-sm text-blue-700 hover:bg-blue-50 text-left"
        >
          <LinkIcon size={14} aria-hidden="true" className="shrink-0 mt-0.5" />
          <span>
            <span className="block font-medium">Link MLB profile</span>
            <span className="block text-xs font-normal text-slate-500">Adds stats and eligible levels</span>
          </span>
        </button>
      )}
    </>
  );
}
