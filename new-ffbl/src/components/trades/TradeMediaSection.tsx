// The AI takes on a completed trade (PLAN step 7). The server decides the state (server/ai/analysis.ts):
// being written, ready, or missing. A failed take is never shown as text: the commissioner gets
// one Retry, which fills in only what's missing and runs even over the monthly cap.
'use client';

import AiText from '@/components/ui/AiText';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useCommishMode } from '@/components/auth/CommishMode';
import { Bot, LineChart, Glasses, MessageSquareWarning, ChevronDown, RotateCw, Mic, AlertCircle } from 'lucide-react';
import type { AnalysisView, TakeKey } from '@/server/ai/analysis';

const TABS = [
  { id: 'stathead', name: 'Stats Guy', desc: 'Advanced Analytics', icon: LineChart },
  { id: 'scout', name: 'Dynasty Guy', desc: 'Future Outlook', icon: Glasses },
  { id: 'familyGuy', name: 'Family Guy', desc: 'Unfiltered Commentary', icon: MessageSquareWarning },
  { id: 'seinfeld', name: 'Seinfeld', desc: 'A Trade About Nothing', icon: Mic },
] as const satisfies readonly { id: TakeKey; name: string; desc: string; icon: unknown }[];

const THEMES: Record<TakeKey, { iconBg: string; container: string; header: string; headerIcon: string; text: string }> = {
  stathead: {
    iconBg: 'bg-blue-100 text-blue-600',
    container: 'bg-white border-slate-200 shadow-sm',
    header: 'bg-slate-50 border-b border-slate-100',
    headerIcon: 'text-blue-600',
    text: 'text-slate-800',
  },
  scout: {
    iconBg: 'bg-amber-100 text-amber-700',
    container: 'bg-[#f8f9fa] bg-[url("https://www.transparenttextures.com/patterns/paper-fibers.png")] border-slate-200 shadow-sm',
    header: 'bg-white/60 border-b border-slate-200 backdrop-blur-sm',
    headerIcon: 'text-amber-700',
    text: 'text-slate-900',
  },
  familyGuy: {
    iconBg: 'bg-red-100 text-red-600',
    container: 'bg-white border-slate-200 shadow-sm',
    header: 'bg-slate-50 border-b border-slate-100',
    headerIcon: 'text-red-600',
    text: 'text-slate-800',
  },
  seinfeld: {
    iconBg: 'bg-indigo-100 text-indigo-600',
    container: 'bg-white border-slate-200 shadow-sm',
    header: 'bg-slate-50 border-b border-slate-100',
    headerIcon: 'text-indigo-600',
    text: 'text-slate-800',
  },
};

const OVER_CAP = "This month's AI cap is reached, so this trade didn't get takes automatically.";

function useRetry(tradeId: string) {
  const router = useRouter();
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const retry = async () => {
    setRunning(true);
    setError(null);
    try {
      const res = await fetch(`/api/trades/${tradeId}/ai`, { method: 'POST' });
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? 'The takes could not be written.');
      const { analysis } = await res.json();
      if (analysis?.status !== 'READY') setError('Some takes still didn’t come through. Try again in a minute.');
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The takes could not be written.');
    } finally {
      setRunning(false);
    }
  };
  return { retry, running, error };
}

function RetryButton({ onClick, running, label }: { onClick: () => void; running: boolean; label: string }) {
  return (
    <button
      onClick={onClick}
      disabled={running}
      className="flex items-center justify-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-4 py-2 text-xs font-black uppercase tracking-wider text-white shadow-md transition-all hover:bg-slate-800 disabled:opacity-50"
    >
      <RotateCw size={14} className={running ? 'animate-spin' : ''} aria-hidden />
      {running ? 'Writing…' : label}
    </button>
  );
}

export default function TradeMediaSection({ view, tradeId }: { view: AnalysisView; tradeId: string }) {
  const router = useRouter();
  const { actsAsCommish: isCommish } = useCommishMode();
  const { retry, running, error } = useRetry(tradeId);
  const [activeTab, setActiveTab] = useState<TakeKey>('stathead');
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);

  // While the takes are being written (about 10 seconds), check back until they land.
  useEffect(() => {
    if (view.state !== 'writing') return;
    const timer = setInterval(() => router.refresh(), 8000);
    return () => clearInterval(timer);
  }, [view.state, router]);

  if (view.state === 'writing') {
    return (
      <div className="mb-8 flex items-center gap-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm" role="status">
        <div className="h-8 w-8 shrink-0 animate-spin rounded-full border-4 border-slate-200 border-t-blue-600" aria-hidden />
        <p className="text-sm font-semibold text-slate-600">The takes on this trade are being written. They&apos;ll show here in a minute.</p>
      </div>
    );
  }

  if (view.state === 'missing') {
    if (!isCommish) return null;
    return (
      <div className="mb-8 flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div className="text-sm text-slate-700">
          <p className="font-bold">This trade has no AI takes yet.</p>
          {view.overCap && <p className="mt-1">{OVER_CAP} Running them now goes over the cap.</p>}
          {error && <p className="mt-1 font-semibold text-red-700">{error}</p>}
        </div>
        <RetryButton onClick={retry} running={running} label="Write takes" />
      </div>
    );
  }

  const tabs = TABS.filter((t) => view.takes[t.id]);
  const active = tabs.find((t) => t.id === activeTab) ?? tabs[0];
  const ActiveIcon = active.icon;
  const theme = THEMES[active.id];

  return (
    <div className="relative z-20 mb-10 animate-in fade-in slide-in-from-top-4 duration-500">
      {isCommish && view.incomplete && (
        <div className="mb-6 flex flex-col items-center justify-between gap-4 rounded-xl border border-amber-200 bg-amber-50 p-4 shadow-sm md:flex-row">
          <div className="flex items-start gap-3 text-sm text-amber-900">
            <AlertCircle size={20} className="shrink-0" aria-hidden />
            <div>
              <p className="font-bold">{view.overCap ? OVER_CAP : 'Some takes didn’t come through.'}</p>
              {error && <p className="mt-1 font-semibold">{error}</p>}
            </div>
          </div>
          <RetryButton onClick={retry} running={running} label="Retry" />
        </div>
      )}

      <div className="mb-4 flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-end">
        <div className="flex items-center gap-3">
          <div className="shrink-0 rounded-lg border border-slate-700 bg-slate-900 p-2 text-emerald-400 shadow-md">
            <Bot size={24} aria-hidden />
          </div>
          <div>
            <h2 className="text-2xl font-black uppercase leading-none tracking-tight text-slate-900">FFBL Media Network</h2>
            <p className="mt-1 text-sm font-bold uppercase tracking-widest text-slate-500">Trade Reaction & Grades</p>
          </div>
        </div>

        <div className="relative z-50 w-full sm:w-64">
          <button
            onClick={() => setIsDropdownOpen(!isDropdownOpen)}
            aria-expanded={isDropdownOpen}
            className="flex w-full items-center justify-between rounded-xl border border-slate-300 bg-white px-4 py-2.5 font-bold text-slate-800 shadow-sm transition-all hover:border-blue-400"
          >
            <div className="flex items-center gap-2">
              <ActiveIcon size={16} className={theme.headerIcon} aria-hidden />
              <span>{active.name}</span>
            </div>
            <ChevronDown size={16} className={`text-slate-400 transition-transform ${isDropdownOpen ? 'rotate-180' : ''}`} aria-hidden />
          </button>

          {isDropdownOpen && <div className="fixed inset-0 z-40" onClick={() => setIsDropdownOpen(false)} />}

          {isDropdownOpen && (
            <div className="absolute left-0 right-0 top-full z-50 mt-2 flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl animate-in fade-in zoom-in-95 duration-200">
              {tabs.map((tab) => {
                const TabIcon = tab.icon;
                return (
                  <button
                    key={tab.id}
                    onClick={() => {
                      setActiveTab(tab.id);
                      setIsDropdownOpen(false);
                    }}
                    className={`flex items-center gap-3 border-b border-slate-100 px-4 py-3 text-left transition-colors last:border-0 hover:bg-slate-50 ${active.id === tab.id ? 'bg-slate-50' : ''}`}
                  >
                    <div className={`shrink-0 rounded-lg p-2 ${THEMES[tab.id].iconBg}`}>
                      <TabIcon size={16} aria-hidden />
                    </div>
                    <div>
                      <div className={`text-sm font-bold ${active.id === tab.id ? 'text-blue-600' : 'text-slate-700'}`}>{tab.name}</div>
                      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{tab.desc}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <div className={`overflow-hidden rounded-xl border transition-colors duration-300 ${theme.container}`}>
        <div className={`flex items-center gap-2 px-5 py-4 ${theme.header}`}>
          <ActiveIcon size={20} className={theme.headerIcon} aria-hidden />
          <h3 className="flex-grow text-sm font-black uppercase tracking-wider text-slate-900">
            {active.name} <span className="ml-1 hidden font-medium capitalize tracking-normal opacity-60 sm:inline-block">— {active.desc}</span>
          </h3>
          {active.id === 'familyGuy' && (
            <span className="rounded border border-red-200 bg-red-100 px-2 py-0.5 text-[9px] font-black uppercase tracking-widest text-red-700">Explicit</span>
          )}
        </div>
        <AiText text={view.takes[active.id]} className={`p-6 text-sm font-medium leading-relaxed md:p-8 ${theme.text}`} />
      </div>
    </div>
  );
}
