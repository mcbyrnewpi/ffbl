// Lets a roster menu offer "Link MLB profile" for a player who has none: until he's linked,
// his minor league eligibility can't be checked, so the menu can only offer MLB.
"use client";

import { useState, type ReactNode } from 'react';
import MlbLinkModal from '@/components/teams/MLBLinkModal';

export function useMlbLink(
  player: { id: string; mlbId?: number | null },
  onLinked: () => void,
): { needsLink: boolean; openLink: () => void; linkModal: ReactNode } {
  const [isOpen, setIsOpen] = useState(false);
  // Search results aren't reloaded after linking, so remember it here.
  const [linkedId, setLinkedId] = useState<string | null>(null);
  return {
    needsLink: player.mlbId === null && linkedId !== player.id,
    openLink: () => setIsOpen(true),
    linkModal: isOpen && (
      <MlbLinkModal
        player={player}
        isOpen
        onClose={() => setIsOpen(false)}
        onSuccess={() => {
          setLinkedId(player.id);
          onLinked();
        }}
      />
    ),
  };
}
