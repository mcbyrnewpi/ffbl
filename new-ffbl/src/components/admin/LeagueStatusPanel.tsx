// The league's year at a glance (step 5b.3, PLAN RH3): the phase, its dates, the draft and the
// limits switch together, with the button that moves the league on. Only the commissioner sees it.
'use client';

import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CalendarClock, CheckCircle2, Loader2, Mail, Lock } from 'lucide-react';
import type { LeagueState } from '@/server/season/state';
import type { ComplianceReport } from '@/server/season/phase';

type Status = { state: Omit<LeagueState, 'tradeDeadline' | 'complianceDate'> & { tradeDeadline: string | null; complianceDate: string | null }; report: ComplianceReport };

const PHASE_LABEL: Record<string, string> = {
  OFFSEASON: 'Offseason',
  POST_COMPLIANCE: 'Compliance (adds closed)',
  REGULAR_SEASON: 'Regular season',
};

/** "Feb 1, 2027, 12:00 PM ET": league time, whatever the commissioner's time zone. */
const etDate = (iso: string) =>
  `${new Date(iso).toLocaleString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })} ET`;

export default function LeagueStatusPanel() {
  const [status, setStatus] = useState<Status | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [emailOverCap, setEmailOverCap] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);

  const apply = useCallback((r: { ok: boolean; data: Status & { error?: string } }) => {
    if (r.ok) setStatus(r.data);
    else setError(r.data.error ?? 'Could not load the league status.');
  }, []);
  const load = useCallback(() => fetchStatus().then(apply), [apply]);

  useEffect(() => {
    fetchStatus().then(apply);
  }, [apply]);

  const post = async (url: string, body?: object) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? 'Something went wrong.');
      return data;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
      return null;
    } finally {
      setBusy(false);
    }
  };

  const startCompliance = async () => {
    const data = await post('/api/season/compliance', { emailOverCap });
    if (!data) return;
    setConfirming(false);
    setNotice(emailOverCap ? `Compliance started. Emailed ${teamsText(data.emailed)}.` : 'Compliance started.');
    await load();
  };

  const emailNow = async () => {
    const data = await post('/api/season/over-cap-email');
    if (data) setNotice(`Emailed ${teamsText(data.emailed)}.`);
  };

  if (!status) {
    return (
      <div className="flex justify-center rounded-2xl border border-slate-200 bg-white py-10">
        {error ? <p className="text-sm text-red-700">{error}</p> : <Loader2 className="animate-spin text-slate-300" />}
      </div>
    );
  }

  const { state, report } = status;
  const over = report.rows.filter((r) => r.over > 0);
  const retired = report.rows.flatMap((r) => r.retiredRostered.map((name) => `${name} (${r.teamName})`));
  const shown = showAll ? report.rows : over;

  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm" aria-labelledby="league-status">
      <div className="flex items-center gap-3 border-b border-slate-100 bg-slate-50 px-6 py-4">
        <CalendarClock size={18} className="text-blue-500" aria-hidden />
        <h2 id="league-status" className="font-black uppercase tracking-tight text-slate-800">
          League status
        </h2>
      </div>

      <div className="space-y-6 p-6">
        <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3">
          <Fact label="Season" value={String(state.activeSeason)} />
          <Fact label="Phase" value={PHASE_LABEL[state.phase] ?? state.phase} />
          <Fact label="Compliance date" value={state.complianceDate ? etDate(state.complianceDate) : 'Not yet'} />
          <Fact label="Trade deadline" value={state.tradeDeadline ? etDate(state.tradeDeadline) : 'None set'} />
          <Fact label="Draft" value={state.draftOpen ? 'Open' : 'Closed'} />
          <Fact label="Roster limits" value={state.limitsEnforced ? 'Enforced' : 'Off'} />
        </dl>

        <div className="border-t border-slate-100 pt-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-900">{report.cap}-player check</h3>
            {report.rows.length > 0 && (
              <button type="button" onClick={() => setShowAll(!showAll)} className="h-10 text-sm font-semibold text-blue-700 hover:underline">
                {showAll ? 'Show teams over the cap' : `Show all ${report.rows.length} teams`}
              </button>
            )}
          </div>
          <p className="mt-1 flex items-center gap-1.5 text-sm text-slate-700">
            {over.length === 0 ? (
              <>
                <CheckCircle2 size={16} className="shrink-0 text-emerald-600" aria-hidden />
                Every team is at or under {report.cap}.
              </>
            ) : (
              <>
                <AlertTriangle size={16} className="shrink-0 text-amber-600" aria-hidden />
                {teamsAre(over.length)} over the cap of {report.cap}.
              </>
            )}
          </p>
          {shown.length > 0 && (
            <ul className="mt-3 divide-y divide-slate-100 rounded-xl border border-slate-200">
              {shown.map((r) => (
                <li key={r.teamId} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                  <span className="font-semibold text-slate-900">{r.teamName}</span>
                  <span className="flex items-center gap-3 tabular-nums text-slate-700">
                    {r.count} / {report.cap}
                    {r.over > 0 && <span className="rounded-md bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-900">{r.over} over</span>}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {retired.length > 0 && <p className="mt-3 text-xs text-slate-600">Retired but still rostered, not counted: {retired.join(', ')}.</p>}
        </div>

        {notice && (
          <p role="status" className="flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">
            <CheckCircle2 size={16} className="shrink-0" aria-hidden />
            {notice}
          </p>
        )}
        {error && (
          <p role="alert" className="flex items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
            <AlertTriangle size={16} className="shrink-0" aria-hidden />
            {error}
          </p>
        )}

        {confirming ? (
          <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-4">
            <p className="text-sm font-bold text-amber-950">Start {state.activeSeason} compliance?</p>
            <ul className="list-disc space-y-1 pl-5 text-sm text-amber-950">
              <li>Managers can&apos;t add free agents until the season starts. Drops, trades, level moves, and placing drafted players still work.</li>
              {over.length > 0 && (
                <li>
                  {teamsAre(over.length)} over the cap. {over.length === 1 ? 'Its' : 'Their'} managers can still drop or trade to get under.
                </li>
              )}
              <li>It goes on the League Wire.</li>
            </ul>
            {over.length > 0 && (
              <label className="flex min-h-10 cursor-pointer items-center gap-2 text-sm text-amber-950">
                <input type="checkbox" checked={emailOverCap} onChange={(e) => setEmailOverCap(e.target.checked)} className="h-5 w-5 rounded border-slate-300" />
                Email {over.length === 1 ? 'that team’s' : 'those teams’'} managers
              </label>
            )}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={startCompliance}
                className="flex h-10 items-center gap-2 rounded-lg bg-blue-600 px-4 text-sm font-bold text-white hover:bg-blue-700 disabled:bg-slate-300"
              >
                {busy ? <Loader2 size={16} className="animate-spin" /> : <Lock size={16} aria-hidden />}
                Start compliance
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => setConfirming(false)}
                className="h-10 rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap gap-2">
            {state.phase === 'OFFSEASON' && (
              <button
                type="button"
                onClick={() => setConfirming(true)}
                className="flex h-10 items-center gap-2 rounded-lg bg-blue-600 px-4 text-sm font-bold text-white hover:bg-blue-700"
              >
                <Lock size={16} aria-hidden />
                Start compliance
              </button>
            )}
            {over.length > 0 && (
              <button
                type="button"
                disabled={busy}
                onClick={emailNow}
                className="flex h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:text-slate-400"
              >
                {busy ? <Loader2 size={16} className="animate-spin" /> : <Mail size={16} aria-hidden />}
                Email teams over the cap
              </button>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

async function fetchStatus() {
  const res = await fetch('/api/season');
  return { ok: res.ok, data: await res.json() };
}

const teamsText = (n: number) => `${n} ${n === 1 ? 'team' : 'teams'}`;
const teamsAre = (n: number) => `${n} ${n === 1 ? 'team is' : 'teams are'}`;

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs font-semibold text-slate-500">{label}</dt>
      <dd className="mt-0.5 text-sm font-bold text-slate-900">{value}</dd>
    </div>
  );
}
