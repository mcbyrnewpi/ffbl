import { useDraggable } from '@dnd-kit/core';
import { useState, useEffect } from 'react';
import { Lock } from 'lucide-react';
import PlayerHeadshot from '../teams/PlayerHeadshot';
import { pickCardText } from '@/lib/picks';

export default function DraggableAsset({ 
  asset, 
  isOverlay = false,
  onRemove,
  onMobileAdd,
  lockedReason
}: { 
  asset: any, 
  isOverlay?: boolean,
  onRemove?: () => void,
  onMobileAdd?: () => void,
  /** Set when the asset can't be added to a trade: shown on the row, which can't be dragged. */
  lockedReason?: string
}) {
  const [isDesktop, setIsDesktop] = useState(true);
  
  useEffect(() => {
    // Set initial value
    setIsDesktop(window.innerWidth >= 768);
    
    // Add resize listener just in case they rotate their device
    const handleResize = () => setIsDesktop(window.innerWidth >= 768);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // If this is the overlay, we append a suffix so dnd-kit doesn't get confused by duplicate IDs
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: isOverlay ? `${asset.id}-overlay` : asset.id,
    data: asset, 
    disabled: !isDesktop || !!lockedReason, 
  });

  // The DragOverlay copy follows the cursor. The original stays in place as a faded ghost,
  // so it deliberately ignores useDraggable's transform: moving it inside the list's
  // overflow-y-auto container made the list scroll sideways during a drag.

  // Visual states
  const baseClasses = `${lockedReason ? "bg-slate-100" : "bg-white"} rounded-md border border-slate-200 p-2 flex items-center justify-between transition-all duration-200`;
  const ghostClasses = isDragging && !isOverlay ? "opacity-30 border-dashed" : lockedReason ? "cursor-not-allowed" : "shadow-sm hover:border-blue-300";
  const overlayClasses = isOverlay ? "shadow-xl scale-105 ring-2 ring-blue-500 cursor-grabbing rotate-2 z-50" : (isDesktop && !lockedReason ? "cursor-grab" : "");
  const nameColor = lockedReason ? "text-slate-500" : "text-slate-800";
  const lockNote = lockedReason && (
    <div className="flex items-center gap-1 text-xs font-medium text-slate-600 mt-0.5">
      <Lock size={12} aria-hidden="true" className="shrink-0" /> {lockedReason}
    </div>
  );

  // 🎯 DRAFT PICK RENDER
  if (asset.type === 'PICK') {
    // The full name ("2027 1st · via Monk's Café") doesn't fit the card; the review shows it.
    const card = asset.meta ? pickCardText(asset.meta, asset.meta.originalTeamName) : { title: asset.name, subtitle: 'Draft Pick' };
    return (
      <div 
        ref={setNodeRef} {...listeners} {...attributes}
        className={`${baseClasses} ${ghostClasses} ${overlayClasses}`}
      >
        <div className="flex items-center gap-2 overflow-hidden pr-1">
            <div className="h-7 w-7 bg-blue-50 text-blue-600 rounded-full flex items-center justify-center text-xs border border-blue-100 flex-shrink-0">
              🎯
            </div>
            <div className="min-w-0">
              <div className={`font-bold text-[11px] md:text-xs ${nameColor} truncate`} title={asset.name}>{card.title}</div>
              <div className="text-[8px] font-bold text-slate-400 uppercase tracking-wider truncate">{card.subtitle}</div>
              {lockNote}
            </div>
        </div>

        <div className="flex items-center flex-shrink-0 gap-1">
            {/* ❌ Remove Button */}
            {onRemove && !isOverlay && (
              <button 
                onPointerDown={(e) => e.stopPropagation()} // Stops dnd-kit from initiating a drag
                onClick={(e) => { e.stopPropagation(); onRemove(); }}
                className="p-1 text-slate-300 hover:text-red-500 hover:bg-red-50 rounded transition-colors z-10 relative"
                title="Remove from block"
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M18 6L6 18M6 6l12 12"/></svg>
              </button>
            )}

            {isDesktop && !lockedReason && (
              <div className="text-slate-300 px-1 hidden md:block">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="9" cy="5" r="1"/><circle cx="9" cy="12" r="1"/><circle cx="9" cy="19" r="1"/><circle cx="15" cy="5" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="15" cy="19" r="1"/></svg>
              </div>
            )}
            
            {/* 📱 Mobile Add Button */}
            {onMobileAdd && !isOverlay && !isDesktop && !lockedReason && (
              <button 
                className="p-1 text-slate-400 hover:text-blue-600 rounded hover:bg-blue-50 transition-colors md:hidden z-10 relative" 
                onPointerDown={(e) => e.stopPropagation()} 
                onClick={(e) => { e.stopPropagation(); onMobileAdd(); }}
              >
                 <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14M12 5l7 7-7 7"/></svg>
              </button>
            )}
        </div>
      </div>
    );
  }

  // ⚾ PLAYER RENDER
  const player = asset.meta;
  const isNotActive = player.status !== 'ACTIVE';

  return (
    <div 
      ref={setNodeRef} {...listeners} {...attributes}
      className={`${baseClasses} ${ghostClasses} ${overlayClasses}`}
    >
      <div className="flex items-center gap-2 overflow-hidden pr-1">
          <div className="relative h-8 w-8 rounded-full overflow-hidden bg-slate-100 flex-shrink-0 border border-slate-200">
            <PlayerHeadshot player={player} />
            {isNotActive && (
              <div className="absolute inset-0 bg-red-900/40 flex items-center justify-center">
                <span className="bg-red-600 text-white text-[6px] font-black px-0.5 rounded uppercase tracking-tighter">
                  {player.status}
                </span>
              </div>
            )}
          </div>

          <div className="min-w-0">
            <div className={`font-bold text-[11px] md:text-xs ${nameColor} truncate leading-tight`}>
              {asset.name}
            </div>
            <div className="flex items-center gap-1 text-[8px] font-bold uppercase mt-0.5">
              <span className="text-blue-700 bg-blue-50 px-1 rounded border border-blue-100">{player.positions?.[0]?.abbrev || '??'}</span>
              <span className="text-slate-400">•</span>
              <span className="text-slate-500 truncate">{player.level}</span>
            </div>
            {lockNote}
          </div>
      </div>
      
      <div className="flex items-center flex-shrink-0 gap-1">
          {/* ❌ Remove Button */}
          {onRemove && !isOverlay && (
            <button 
              onPointerDown={(e) => e.stopPropagation()} // Stops dnd-kit from initiating a drag
              onClick={(e) => { e.stopPropagation(); onRemove(); }}
              className="p-1 text-slate-300 hover:text-red-500 hover:bg-red-50 rounded transition-colors z-10 relative"
              title="Remove from block"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M18 6L6 18M6 6l12 12"/></svg>
            </button>
          )}

          {isDesktop && !lockedReason && (
            <div className="text-slate-300 px-1 hidden md:block">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="9" cy="5" r="1"/><circle cx="9" cy="12" r="1"/><circle cx="9" cy="19" r="1"/><circle cx="15" cy="5" r="1"/><circle cx="15" cy="12" r="1"/><circle cx="15" cy="19" r="1"/></svg>
            </div>
          )}
          
          {/* 📱 Mobile Add Button */}
          {onMobileAdd && !isOverlay && !isDesktop && !lockedReason && (
            <button 
              className="p-1 text-slate-400 hover:text-blue-600 rounded hover:bg-blue-50 transition-colors md:hidden z-10 relative" 
              onPointerDown={(e) => e.stopPropagation()} 
              onClick={(e) => { e.stopPropagation(); onMobileAdd(); }}
            >
               <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14M12 5l7 7-7 7"/></svg>
            </button>
          )}
      </div>
    </div>
  );
}