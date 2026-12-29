// src/components/teams/PlayerActionMenu.tsx
"use client";

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { useCommishMode } from '@/components/auth/CommishMode';
import { 
  ArrowRightLeft, 
  UserMinus, 
  UserPlus, 
  ArrowUpCircle, 
  Stethoscope, 
  Ban, 
  Settings, 
  ChevronDown, 
  Lock,
  CalendarOff
} from 'lucide-react';
import LevelMenuItems, { useLevelOptions } from '@/components/roster/LevelMenuItems';
import MenuPanel from '@/components/roster/MenuPanel';
import { useMlbLink } from '@/components/roster/useMlbLink';
import { legalLevels, manageChoices } from '@/lib/roster-menu';
import TradeProposedBadge from '@/components/trades/TradeProposedBadge';
import { fetchLeagueSettings, useAddsClosed } from '@/components/roster/useAddsClosed';
import { useAddTeam } from '@/components/roster/useAddTeam';
import { ADDS_CLOSED_MESSAGE } from '@/server/season/state';

interface Props {
  player: any;
  isMyTeam: boolean;
  dropUp?: boolean;
}

export default function PlayerActionMenu({ player, isMyTeam, dropUp = false }: Props) {
  const router = useRouter();
  const { data: session } = useSession();
  const myTeamId = (session?.user as any)?.teamId;
  // In Commish Mode (5c) another team's players get the Manage menu too; the server allows it.
  const { actsAsCommish } = useCommishMode();
  const managesOtherTeam = !isMyTeam && actsAsCommish && Boolean(player.teamId);
  // A free agent's add goes to the viewer's team, or in Commish Mode to any team (5c.1).
  const addTeam = useAddTeam();

  const [isOpen, setIsOpen] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isDeadlinePassed, setIsDeadlinePassed] = useState(false);
  const addsClosed = useAddsClosed();
  
  const { options, isLoading: isLoadingLevels } = useLevelOptions(player.id, isOpen);
  // Reopen with his real levels once he's linked.
  const { needsLink, openLink, linkModal } = useMlbLink(player, () => setIsOpen(true));
  const [showIl60Form, setShowIl60Form] = useState(false);
  const [retroDate, setRetroDate] = useState("");

  // One shared settings request for every menu on the page.
  useEffect(() => {
    fetchLeagueSettings().then(settings => {
      if (settings?.tradeDeadline) {
        setIsDeadlinePassed(new Date() > new Date(settings.tradeDeadline));
      }
    }).catch(err => console.error("Failed to fetch settings for deadline check", err));
  }, []);

  const handleAction = async (payload: any) => {
    setIsProcessing(true);
    try {
      const res = await fetch(`/api/players/${player.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      
      if (!res.ok) {
        const error = await res.json();
        alert(error.error || "Failed to process roster move.");
      } else {
        setIsOpen(false);
        setShowIl60Form(false);
        router.refresh(); 
      }
    } catch (err) {
      alert("Something went wrong.");
    } finally {
      setIsProcessing(false);
    }
  };

  if (!myTeamId && !managesOtherTeam && !(actsAsCommish && !player.teamId)) return null;

  // 🚨 STATE 1: FREE AGENT (Dropdown to select level)
  if (!player.teamId && addsClosed) {
    return (
      <div
        className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 text-slate-500 text-xs font-bold rounded-lg border border-slate-200 whitespace-nowrap cursor-not-allowed"
        title={ADDS_CLOSED_MESSAGE}
      >
        <Lock size={14} aria-hidden="true" /> Adds closed
      </div>
    );
  }
  if (!player.teamId) {
    return (
      <div className="relative">
        <button 
          onClick={(e) => { e.stopPropagation(); setIsOpen(!isOpen); }}
          disabled={isProcessing}
          className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg transition-all border shadow-sm whitespace-nowrap ${
            isOpen ? 'bg-emerald-800 text-white border-emerald-800' : 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-600 hover:text-white'
          }`}
        >
          <UserPlus size={14} /> {isProcessing ? 'Adding...' : 'Add Player'}
          <ChevronDown size={14} className={`transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`} />
        </button>

        {isOpen && (
          <MenuPanel align="right" dropUp={dropUp} onClose={() => setIsOpen(false)}>
            {addTeam.picker}
            <div className="px-3 py-1.5 text-[10px] font-black uppercase text-slate-400 tracking-wider">Assign to Level</div>
            
            <LevelMenuItems
              levels={legalLevels(options)}
              isLoading={isLoadingLevels}
              label={(level) => `Add to ${level}`}
              onChoose={(level) => handleAction({ teamId: addTeam.teamId, level, status: 'ACTIVE' })}
              onLink={needsLink ? () => { setIsOpen(false); openLink(); } : undefined}
            />
          </MenuPanel>
        )}
        {linkModal}
      </div>
    );
  }

  // In a pending trade: nothing to do until it's settled. The API refuses changes too (PLAN T7).
  // Here rather than in each caller, so every roster view shows it.
  if (player.isTradeLocked) {
    return <TradeProposedBadge tradeId={player.pendingTradeId} className="py-1.5 text-xs rounded-lg" />;
  }

  // 🚨 STATE 2: SOMEONE ELSE'S TEAM (WITH DEADLINE CHECK)
  if (!isMyTeam && !managesOtherTeam) {
    if (isDeadlinePassed) {
      return (
        <div 
          className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 text-slate-400 text-xs font-bold rounded-lg border border-slate-200 shadow-sm whitespace-nowrap cursor-not-allowed"
          title="The trade deadline has passed"
        >
          <CalendarOff size={14} /> Trade Closed
        </div>
      );
    }

    return (
      <button 
        onClick={(e) => {
          e.stopPropagation();
          router.push(`/trades/build?addPlayer=${player.id}`);
        }}
        className="flex items-center gap-1.5 px-3 py-1.5 bg-blue-50 text-blue-600 hover:bg-blue-600 hover:text-white text-xs font-bold rounded-lg transition-colors border border-blue-100 shadow-sm whitespace-nowrap"
      >
        <ArrowRightLeft size={14} /> Trade
      </button>
    );
  }

  // 🚨 STATE 3: MY TEAM (Show Management Dropdown)
  const isIL60Locked = player.status === 'IL_60' && player.il60UnlockDate && new Date(player.il60UnlockDate) > new Date();

  const { levels, activate } = manageChoices(player, options);
  const mustChooseLevel = activate === 'choose-level';

  return (
    <div className="relative">
      <button 
        onClick={(e) => { e.stopPropagation(); setIsOpen(!isOpen); setShowIl60Form(false); }}
        disabled={isProcessing}
        className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold rounded-lg transition-all border shadow-sm whitespace-nowrap ${
          isOpen ? 'bg-slate-800 text-white border-slate-800' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
        }`}
      >
        <Settings size={14} />
        {isProcessing ? 'Saving...' : 'Manage'}
        <ChevronDown size={14} className={`transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`} />
      </button>

      {isOpen && (
        <MenuPanel align="right" dropUp={dropUp} onClose={() => setIsOpen(false)}>
          {isIL60Locked ? (
            <>
              <div className="px-3 py-3 bg-red-50 border-b border-red-100 text-center">
                <Lock size={16} className="text-red-600 mx-auto mb-1" />
                <p className="text-[10px] font-black uppercase text-red-800 tracking-wider mb-2">Locked on 60-Day IL</p>
                
                <div className="flex flex-col gap-1 bg-white/60 rounded p-1.5 border border-red-100">
                  <p className="text-[10px] text-red-700 flex justify-between">
                    <span className="font-bold">Placed:</span> 
                    <span>{new Date(new Date(player.il60UnlockDate).getTime() - (60 * 24 * 60 * 60 * 1000)).toLocaleDateString()}</span>
                  </p>
                  <p className="text-[10px] text-red-700 flex justify-between">
                    <span className="font-bold">Eligible:</span> 
                    <span>{new Date(player.il60UnlockDate).toLocaleDateString()}</span>
                  </p>
                </div>
              </div>
              <div className="pt-1">
                <button onClick={() => handleAction({ teamId: null })} className="w-full flex items-center justify-center gap-2 px-3 py-2 text-sm text-red-600 hover:bg-red-50 font-bold">
                  <UserMinus size={14} /> Drop Player
                </button>
              </div>
            </>
          ) : (
            <>
              {(isLoadingLevels || levels.length > 0 || needsLink) && (
                <div className="px-3 py-1.5 text-[10px] font-black uppercase text-slate-400 tracking-wider">
                  {!isLoadingLevels && mustChooseLevel ? 'Activate to…' : 'Level Assignment'}
                </div>
              )}
              <LevelMenuItems
                levels={levels}
                isLoading={isLoadingLevels}
                label={(level) => (mustChooseLevel ? `Activate to ${level}` : level === 'MLB' ? 'Promote to MLB' : `Assign to ${level}`)}
                onChoose={(level) => handleAction(mustChooseLevel ? { level, status: 'ACTIVE' } : { level })}
                onLink={needsLink ? () => { setIsOpen(false); openLink(); } : undefined}
              />

              <div className="px-3 py-1.5 text-[10px] font-black uppercase text-slate-400 tracking-wider mt-1 border-t border-slate-100">Status</div>
              
              {!isLoadingLevels && activate === 'at-level' && (
                <button onClick={() => handleAction({ status: 'ACTIVE' })} className="w-full flex items-center gap-2 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50 text-left">
                  <ArrowUpCircle size={14} className="text-blue-500" /> Set Active
                </button>
              )}
              {player.status !== 'NA' && (
                <button onClick={() => handleAction({ status: 'NA' })} className="w-full flex items-center gap-2 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50 text-left">
                  <Ban size={14} className="text-slate-400" /> Move to NA
                </button>
              )}
              {player.status !== 'IL' && (
                <button onClick={() => handleAction({ status: 'IL' })} className="w-full flex items-center gap-2 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50 text-left">
                  <Stethoscope size={14} className="text-red-500" /> Move to IL
                </button>
              )}
              
              {player.status !== 'IL_60' && !showIl60Form && (
                <button onClick={(e) => { e.stopPropagation(); setShowIl60Form(true); }} className="w-full flex items-center gap-2 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50 text-left">
                  <Stethoscope size={14} className="text-red-700" /> Move to 60-Day IL
                </button>
              )}

              {showIl60Form && (
                <div className="px-3 py-2 bg-red-50 border-t border-b border-red-100 mt-1">
                  <label className="text-[10px] font-bold uppercase text-red-800 mb-1 block">Retroactive Date (Optional)</label>
                  <input 
                    type="date" 
                    className="w-full text-xs p-1.5 border border-red-200 rounded mb-2 outline-none focus:border-red-400"
                    value={retroDate}
                    onChange={(e) => setRetroDate(e.target.value)}
                    onClick={(e) => e.stopPropagation()}
                  />
                  <div className="flex gap-2">
                    <button 
                      onClick={() => handleAction({ status: 'IL_60', retroactiveDate: retroDate || undefined })}
                      className="flex-1 bg-red-700 text-white text-[11px] font-bold py-1.5 rounded hover:bg-red-800 transition-colors"
                    >
                      Confirm
                    </button>
                    <button 
                      onClick={(e) => { e.stopPropagation(); setShowIl60Form(false); }}
                      className="flex-1 bg-white text-slate-600 text-[11px] font-bold py-1.5 rounded border border-slate-200 hover:bg-slate-50 transition-colors"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              <div className="border-t border-slate-100 mt-1 pt-1">
                {managesOtherTeam && !isDeadlinePassed && (
                  <button onClick={() => router.push(`/trades/build?addPlayer=${player.id}`)} className="w-full flex items-center gap-2 px-3 py-2 text-sm text-blue-700 hover:bg-blue-50 font-medium text-left">
                    <ArrowRightLeft size={14} /> Propose trade
                  </button>
                )}
                <button onClick={() => handleAction({ teamId: null })} className="w-full flex items-center gap-2 px-3 py-2 text-sm text-red-600 hover:bg-red-50 font-medium text-left">
                  <UserMinus size={14} /> Drop Player
                </button>
              </div>
            </>
          )}
        </MenuPanel>
      )}
      {linkModal}
    </div>
  );
}