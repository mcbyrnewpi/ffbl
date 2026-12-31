// The AI analysis of a completed trade (PLAN steps 7 and 9): the verdict first (letter grades per
// team for This season, Long term and Overall, and its reasons), then the four takes. The server
// decides the state (server/ai/analysis.ts): being written, ready, or missing. A failure is never
// shown as text: the commissioner gets one Retry, which fills in only what's missing and runs even
// over the monthly cap.
'use client';

import AiText from '@/components/ui/AiText';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useCommishMode } from '@/components/auth/CommishMode';
import { Bot, FlaskConical, BriefcaseBusiness, MessageSquareWarning, ChevronDown, RotateCw, Mic, AlertCircle, Scale } from 'lucide-react';
import type { AnalysisView, TakeKey } from '@/server/ai/analysis';
import type { Verdict } from '@/server/ai/verdict';

const TABS = [
  { id: 'rnd', name: 'R&D', desc: 'Current Value', icon: FlaskConical },
  { id: 'frontOffice', name: 'Front Office', desc: 'Dynasty Outlook', icon: BriefcaseBusiness },
  { id: 'familyGuy', name: 'Family Guy', desc: 'Unfiltered Commentary', icon: MessageSquareWarning },
  { id: 'seinfeld', name: 'Seinfeld', desc: 'A Trade About Nothing', icon: Mic },
] as const satisfies readonly { id: TakeKey; name: string; desc: string; icon: unknown }[];

const THEMES: Record<TakeKey, { iconBg: string; container: string; header: string; headerIcon: string; text: string }> = {
  rnd: {
    iconBg: 'bg-blue-100 text-blue-600',
    container: 'bg-white border-slate-200 shadow-sm',
    header: 'bg-slate-50 border-b border-slate-100',
    headerIcon: 'text-blue-600',
    text: 'text-slate-800',
  },
  frontOffice: {
    iconBg: 'bg-amber-100 text-amber-700',
    container: 'bg-white border-slate-200 shadow-sm',
    header: 'bg-slate-50 border-b border-slate-100',
    headerIcon: 'text-amber-700',
    text: 'text-slate-800',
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

const OVER_CAP = "This month's AI cap is reached, so this trade didn't get its analysis automatically.";

const GRADE_COLUMNS = [
  ['thisSeason', 'This season'],
  ['longTerm', 'Long term'],
  ['overall', 'Overall'],
] as const;

// Grades are text in a box, never colour alone (the owner is red-green colourblind).
function Grade({ grade, strong }: { grade: string; strong?: boolean }) {
  return (
    <span
      className={`inline-flex min-w-10 justify-center rounded-md border px-2 py-1 text-sm font-black ${strong ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-300 bg-white text-slate-900'}`}
    >
      {grade}
    </span>
  );
}

function VerdictCard({ verdict }: { verdict: Verdict }) {
  return (
    <section className="mb-6 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm" aria-labelledby="trade-verdict">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50 px-5 py-4">
        <div className="flex items-center gap-2">
          <Scale size={18} className="text-slate-700" aria-hidden />
          <h3 id="trade-verdict" className="text-sm font-black uppercase tracking-wider text-slate-900">
            The Verdict
          </h3>
        </div>
        <p className="text-xs font-semibold text-slate-600" title={verdict.confidenceNote}>
          Confidence: {verdict.confidence}
        </p>
      </div>

      <div className="overflow-x-auto px-5 pt-4">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="text-xs font-bold uppercase tracking-wider text-slate-500">
              <th className="pb-2 pr-3 font-bold">Team</th>
              {GRADE_COLUMNS.map(([, label]) => (
                <th key={label} className="w-16 px-1 pb-2 text-center font-bold sm:w-24">
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {/* The summary gets its own full-width row, so a phone doesn't squeeze it beside the grades (owner, 2027-01-01). */}
            {verdict.teams.flatMap((t) => [
              <tr key={t.team} className="border-t border-slate-100">
                <th scope="row" className="pt-3 pr-3 font-bold text-slate-900">
                  {t.team}
                </th>
                {GRADE_COLUMNS.map(([key]) => (
                  <td key={key} className="px-1 pt-3 text-center">
                    <Grade grade={t[key]} strong={key === 'overall'} />
                  </td>
                ))}
              </tr>,
              <tr key={`${t.team}-summary`}>
                <td colSpan={GRADE_COLUMNS.length + 1} className="pb-3 pt-2 text-xs text-slate-600">
                  {t.summary}
                </td>
              </tr>,
            ])}
          </tbody>
        </table>
      </div>

      <div className="space-y-3 px-5 pb-5 pt-2 text-sm text-slate-800">
        <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs font-semibold text-slate-600">
          <span>
            Wins this season: <span className="font-bold text-slate-900">{verdict.thisSeasonWinner}</span>
          </span>
          <span>
            Wins long term: <span className="font-bold text-slate-900">{verdict.longTermWinner}</span>
          </span>
        </p>
        <ul className="list-disc space-y-1.5 pl-5">
          {verdict.reasons.map((r) => (
            <li key={r.text}>{r.text}</li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function useRetry(tradeId: string) {
  const router = useRouter();
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const retry = async () => {
    setRunning(true);
    setError(null);
    try {
      const res = await fetch(`/api/trades/${tradeId}/ai`, { method: 'POST' });
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? 'The analysis could not be written.');
      const { analysis } = await res.json();
      if (analysis?.status !== 'READY') setError('Some of it still didn’t come through. Try again in a minute.');
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The analysis could not be written.');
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
  const [activeTab, setActiveTab] = useState<TakeKey>('rnd');
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);

  // While the analysis is being written (about a minute), check back until it lands.
  useEffect(() => {
    if (view.state !== 'writing') return;
    const timer = setInterval(() => router.refresh(), 8000);
    return () => clearInterval(timer);
  }, [view.state, router]);

  if (view.state === 'writing') {
    return (
      <div className="flex items-center gap-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm" role="status">
        <div className="h-8 w-8 shrink-0 animate-spin rounded-full border-4 border-slate-200 border-t-blue-600" aria-hidden />
        <p className="text-sm font-semibold text-slate-600">The verdict and takes on this trade are being written. They&apos;ll show here in a minute or two.</p>
      </div>
    );
  }

  if (view.state === 'missing') {
    if (!isCommish) return null;
    return (
      <div className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div className="text-sm text-slate-700">
          <p className="font-bold">This trade has no AI analysis yet.</p>
          {view.overCap && <p className="mt-1">{OVER_CAP} Running them now goes over the cap.</p>}
          {error && <p className="mt-1 font-semibold text-red-700">{error}</p>}
        </div>
        <RetryButton onClick={retry} running={running} label="Write analysis" />
      </div>
    );
  }

  const tabs = TABS.filter((t) => view.takes[t.id]);
  const active = tabs.find((t) => t.id === activeTab) ?? tabs[0];

  return (
    <section aria-labelledby="trade-analysis" className="relative z-20 animate-in fade-in duration-500">
      {isCommish && view.incomplete && (
        <div className="mb-6 flex flex-col items-center justify-between gap-4 rounded-xl border border-amber-200 bg-amber-50 p-4 shadow-sm md:flex-row">
          <div className="flex items-start gap-3 text-sm text-amber-900">
            <AlertCircle size={20} className="shrink-0" aria-hidden />
            <div>
              <p className="font-bold">{view.overCap ? OVER_CAP : view.verdict ? 'Some takes didn’t come through.' : 'The verdict didn’t come through.'}</p>
              {error && <p className="mt-1 font-semibold">{error}</p>}
            </div>
          </div>
          <RetryButton onClick={retry} running={running} label="Retry" />
        </div>
      )}

      <div className="mb-3 flex items-center gap-2">
        <Bot size={20} className="text-slate-500" aria-hidden />
        <h2 id="trade-analysis" className="text-lg font-semibold text-slate-900">
          Trade analysis
        </h2>
        <span className="text-xs font-medium text-slate-500">by AI</span>
      </div>

      {view.verdict && <VerdictCard verdict={view.verdict} />}

      {active && <Takes active={active} tabs={tabs} takes={view.takes} isDropdownOpen={isDropdownOpen} setIsDropdownOpen={setIsDropdownOpen} setActiveTab={setActiveTab} />}
    </section>
  );
}

type Tab = (typeof TABS)[number];

function Takes({
  active,
  tabs,
  takes,
  isDropdownOpen,
  setIsDropdownOpen,
  setActiveTab,
}: {
  active: Tab;
  tabs: Tab[];
  takes: Partial<Record<TakeKey, string>>;
  isDropdownOpen: boolean;
  setIsDropdownOpen: (open: boolean) => void;
  setActiveTab: (tab: TakeKey) => void;
}) {
  const ActiveIcon = active.icon;
  const theme = THEMES[active.id];
  return (
    <section aria-labelledby="trade-takes">
      {/* The takes get their own heading, so they read as a section after the verdict (owner, 2027-01-01). */}
      <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <h3 id="trade-takes" className="text-sm font-black uppercase tracking-wider text-slate-900">
          The takes
        </h3>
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
        <AiText text={takes[active.id]} className={`p-6 text-sm font-medium leading-relaxed md:p-8 ${theme.text}`} />
      </div>
    </section>
  );
}
