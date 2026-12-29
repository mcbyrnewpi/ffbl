// The league's year at a glance (step 5b.3, PLAN RH3): the phase, its dates, the draft and the
// limits switch together, with the buttons that move the league on. Only the commissioner sees it.
'use client';

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { AlertTriangle, CalendarCheck, CalendarClock, CalendarX, CheckCircle2, Loader2, Lock, Mail, Ruler } from 'lucide-react';
import type { LeagueState } from '@/server/season/state';
import type { ComplianceReport, EndSeasonChecklist, StartSeasonChecklist } from '@/server/season/phase';
import type { OverLimitTeam } from '@/server/season/limits';
import { overCapNotice, overLimitNotice, type Notice } from '@/server/season/notices';

type Status = {
  state: Omit<LeagueState, 'tradeDeadline' | 'complianceDate'> & { tradeDeadline: string | null; complianceDate: string | null };
  report: ComplianceReport;
  overLimit: OverLimitTeam[];
  startChecklist: StartSeasonChecklist | null;
  endChecklist: EndSeasonChecklist | null;
  /** Managers with an email address, by team, for the teams an email would go to. */
  managers: Record<string, number>;
};
type Confirming = 'compliance' | 'limitsOn' | 'limitsOff' | 'start' | 'end' | 'emailCap' | 'emailLimit' | null;
type Point = string | false | { text: string; ok: boolean };

const PHASE_LABEL: Record<string, string> = {
  OFFSEASON: 'Offseason',
  // To the commissioner it's all the offseason until the draft is done (owner, 2026-12-29).
  POST_COMPLIANCE: 'Offseason, after compliance (adds closed)',
  REGULAR_SEASON: 'Regular season',
};

/** "Feb 1, 2027, 12:00 PM ET": league time, whatever the commissioner's time zone. */
const etDate = (iso: string) =>
  `${new Date(iso).toLocaleString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })} ET`;

export default function LeagueStatusPanel() {
  const [status, setStatus] = useState<Status | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<Confirming>(null);
  const [sendEmail, setSendEmail] = useState(false);
  // Start season turns limits on and End season turns them off, unless the commissioner unticks it.
  const [flipLimits, setFlipLimits] = useState(true);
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

  const ask = (which: Confirming) => {
    setConfirming(which);
    setSendEmail(false);
    setFlipLimits(true);
    setNotice(null);
    setError(null);
  };

  const done = async (message: string) => {
    setConfirming(null);
    setNotice(message);
    await load();
  };

  // Say so when the email service refused some, rather than only counting the ones sent.
  const emailFailures = (data: { emailFailed?: number }) => {
    if (data.emailFailed) setError(`${teamsText(data.emailFailed)} weren't emailed: the email service refused them. Use the email button below to try again.`);
  };

  const startCompliance = async () => {
    const data = await post('/api/season/compliance', { emailOverCap: sendEmail });
    if (data) {
      await done(sendEmail ? `Compliance started. Emailed ${teamsText(data.emailed)}.` : 'Compliance started.');
      emailFailures(data);
    }
  };

  const setLimits = async (enforce: boolean) => {
    const data = await post('/api/season/limits', { enforce, emailOverLimit: sendEmail });
    if (data) {
      await done(enforce ? (sendEmail ? `Roster limits are on. Emailed ${teamsText(data.emailed)}.` : 'Roster limits are on.') : 'Roster limits are off.');
      emailFailures(data);
    }
  };

  const startSeason = async () => {
    const turnLimitsOn = flipLimits && !status?.state.limitsEnforced;
    const data = await post('/api/season/start', { turnLimitsOn, emailOverLimit: turnLimitsOn && sendEmail });
    if (data) {
      await done(turnLimitsOn && sendEmail ? `The season has started. Emailed ${teamsText(data.emailed)}.` : 'The season has started.');
      emailFailures(data);
    }
  };

  const endSeason = async () => {
    const data = await post('/api/season/end', { turnLimitsOff: flipLimits && Boolean(status?.state.limitsEnforced) });
    if (data) await done('The season has ended, and the offseason has started.');
  };

  const email = async (url: string) => {
    const data = await post(url);
    if (data) {
      setConfirming(null);
      setNotice(`Emailed ${teamsText(data.emailed)}.`);
      emailFailures(data);
    }
  };

  if (!status) {
    return (
      <div className="flex justify-center rounded-2xl border border-slate-200 bg-white py-10">
        {error ? <p className="text-sm text-red-700">{error}</p> : <Loader2 className="animate-spin text-slate-300" />}
      </div>
    );
  }

  const { state, report, overLimit } = status;
  const overCap = report.rows.filter((r) => r.over > 0);
  const retired = report.rows.flatMap((r) => r.retiredRostered.map((name) => `${name} (${r.teamName})`));
  const shown = showAll ? report.rows : overCap;
  const theirManagers = (n: number) => `Email ${n === 1 ? 'that team’s' : 'those teams’'} managers`;
  const start = status.startChecklist;
  const end = status.endChecklist;
  const turningLimitsOn = flipLimits && !state.limitsEnforced;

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
          <Summary ok={overCap.length === 0}>
            {overCap.length === 0 ? `Every team is at or under ${report.cap}.` : `${teamsAre(overCap.length)} over the cap of ${report.cap}.`}
          </Summary>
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

        <div className="border-t border-slate-100 pt-5">
          <h3 className="text-sm font-bold text-slate-900">Roster limits</h3>
          {state.limitsEnforced ? (
            <Summary ok={overLimit.length === 0}>{overLimit.length === 0 ? 'Every team is within its limits.' : `${teamsAre(overLimit.length)} over a limit.`}</Summary>
          ) : (
            <p className="mt-1 text-sm text-slate-700">
              Off: trades, roster moves, and placing drafted players aren&apos;t checked.
              {overLimit.length > 0 && ` Turned on now, ${teamsWould(overLimit.length)} be over a limit.`}
            </p>
          )}
          {overLimit.length > 0 && (
            <ul className="mt-3 divide-y divide-slate-100 rounded-xl border border-slate-200">
              {overLimit.map((t) => (
                <li key={t.teamId} className="px-4 py-2.5 text-sm">
                  <span className="font-semibold text-slate-900">{t.teamName}</span>
                  <span className="block text-slate-700">{t.problems.join(' ')}</span>
                </li>
              ))}
            </ul>
          )}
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

        {confirming === 'compliance' && (
          <Confirm
            title={`Start ${state.activeSeason} compliance?`}
            points={[
              'Managers can’t add free agents until the season starts. Drops, trades, level moves, and placing drafted players still work.',
              overCap.length > 0 && `${teamsAre(overCap.length)} over the cap. ${overCap.length === 1 ? 'Its' : 'Their'} managers can still drop or trade to get under.`,
              'It goes on the League Wire.',
            ]}
            emailLabel={overCap.length > 0 ? theirManagers(overCap.length) : null}
            sendEmail={sendEmail}
            setSendEmail={setSendEmail}
            action="Start compliance"
            icon={<Lock size={16} aria-hidden />}
            busy={busy}
            onConfirm={startCompliance}
            onCancel={() => setConfirming(null)}
          />
        )}
        {confirming === 'limitsOn' && (
          <Confirm
            title="Turn roster limits on?"
            points={[
              'Trades, roster moves, and placing drafted players are checked against the limits.',
              overLimit.length > 0 &&
                `${teamsAre(overLimit.length)} over a limit. Nothing can move into a full level or list, and a trade must leave the roster within its limits.`,
              'It goes on the League Wire.',
            ]}
            emailLabel={overLimit.length > 0 ? theirManagers(overLimit.length) : null}
            sendEmail={sendEmail}
            setSendEmail={setSendEmail}
            action="Turn limits on"
            icon={<Ruler size={16} aria-hidden />}
            busy={busy}
            onConfirm={() => setLimits(true)}
            onCancel={() => setConfirming(null)}
          />
        )}
        {confirming === 'limitsOff' && (
          <Confirm
            title="Turn roster limits off?"
            points={['Trades, roster moves, and placing drafted players stop being checked against the limits.', 'It goes on the League Wire.']}
            emailLabel={null}
            sendEmail={false}
            setSendEmail={setSendEmail}
            action="Turn limits off"
            icon={<Ruler size={16} aria-hidden />}
            busy={busy}
            onConfirm={() => setLimits(false)}
            onCancel={() => setConfirming(null)}
          />
        )}

        {confirming === 'emailCap' && overCap.length > 0 && (
          <Confirm
            title={`Email the managers of ${teamsText(overCap.length)} over the cap?`}
            points={recipients(overCap, status.managers)}
            preview={overCapNotice({ ...overCap[0], cap: report.cap, afterCompliance: state.phase !== 'OFFSEASON' })}
            previewTeam={overCap[0].teamName}
            emailLabel={null}
            sendEmail={false}
            setSendEmail={setSendEmail}
            action="Send emails"
            icon={<Mail size={16} aria-hidden />}
            busy={busy}
            onConfirm={() => email('/api/season/over-cap-email')}
            onCancel={() => setConfirming(null)}
          />
        )}
        {confirming === 'emailLimit' && overLimit.length > 0 && (
          <Confirm
            title={`Email the managers of ${teamsText(overLimit.length)} over a limit?`}
            points={recipients(overLimit, status.managers)}
            preview={overLimitNotice(overLimit[0])}
            previewTeam={overLimit[0].teamName}
            emailLabel={null}
            sendEmail={false}
            setSendEmail={setSendEmail}
            action="Send emails"
            icon={<Mail size={16} aria-hidden />}
            busy={busy}
            onConfirm={() => email('/api/season/over-limit-email')}
            onCancel={() => setConfirming(null)}
          />
        )}
        {confirming === 'start' && start && (
          <Confirm
            title={`Start the ${state.activeSeason} season?`}
            points={[
              start.draft.kind === 'complete'
                ? { ok: true, text: `The ${state.draftYear} draft is complete.` }
                : start.draft.kind === 'open'
                  ? { ok: false, text: `The ${state.draftYear} draft isn’t finished: ${start.draft.picksLeft} ${start.draft.picksLeft === 1 ? 'pick' : 'picks'} left.` }
                  : { ok: false, text: `The ${state.draftYear} draft order isn’t set.` },
              start.awaitingPlacement.length === 0
                ? { ok: true, text: 'Every drafted player is placed.' }
                : { ok: false, text: `${playersAwait(start.awaitingPlacement)} placement: ${start.awaitingPlacement.map((t) => `${t.teamName} ${t.count}`).join(', ')}.` },
              (state.limitsEnforced || turningLimitsOn) &&
                (start.overLimit.length === 0
                  ? { ok: true, text: 'Every team is within its limits.' }
                  : { ok: false, text: `${teamsWould(start.overLimit.length)} be over a limit: ${start.overLimit.map((t) => t.teamName).join(', ')}.` }),
              'Closes the draft. It goes on the League Wire.',
            ]}
            toggles={state.limitsEnforced ? [] : [{ label: 'Turn roster limits on', checked: flipLimits, onChange: setFlipLimits }]}
            emailLabel={turningLimitsOn && start.overLimit.length > 0 ? theirManagers(start.overLimit.length) : null}
            sendEmail={sendEmail}
            setSendEmail={setSendEmail}
            action="Start season"
            icon={<CalendarCheck size={16} aria-hidden />}
            busy={busy}
            onConfirm={startSeason}
            onCancel={() => setConfirming(null)}
          />
        )}
        {confirming === 'end' && end && (
          <Confirm
            title={`End the ${end.year} season?`}
            points={[
              end.champion ? { ok: true, text: `Champion: ${end.champion}.` } : { ok: false, text: `No champion entered for ${end.year} yet.` },
              end.standingsEntered >= end.teams
                ? { ok: true, text: `Final standings entered for all ${end.teams} teams.` }
                : { ok: false, text: `Final standings entered for ${end.standingsEntered} of ${end.teams} teams.` },
              `Starts the offseason, and creates any missing picks for the ${joinYears(end.pickYears)} drafts.`,
              'It goes on the League Wire.',
            ]}
            toggles={state.limitsEnforced ? [{ label: 'Turn roster limits off for the offseason', checked: flipLimits, onChange: setFlipLimits }] : []}
            emailLabel={null}
            sendEmail={false}
            setSendEmail={setSendEmail}
            action="End season"
            icon={<CalendarX size={16} aria-hidden />}
            busy={busy}
            onConfirm={endSeason}
            onCancel={() => setConfirming(null)}
          />
        )}

        {confirming === null && start?.draft.kind === 'complete' && (
          <p className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
            <CheckCircle2 size={16} className="shrink-0 text-emerald-600" aria-hidden />
            The {state.draftYear} draft is complete. Start the season when you’re ready.
          </p>
        )}

        {confirming === null && (
          <div className="flex flex-wrap gap-2">
            {state.phase === 'OFFSEASON' && (
              <PrimaryButton onClick={() => ask('compliance')} icon={<Lock size={16} aria-hidden />}>
                Start compliance
              </PrimaryButton>
            )}
            {state.phase === 'POST_COMPLIANCE' && (
              <PrimaryButton onClick={() => ask('start')} icon={<CalendarCheck size={16} aria-hidden />}>
                Start season
              </PrimaryButton>
            )}
            {state.phase === 'REGULAR_SEASON' && (
              <PrimaryButton onClick={() => ask('end')} icon={<CalendarX size={16} aria-hidden />}>
                End season
              </PrimaryButton>
            )}
            <SecondaryButton onClick={() => ask(state.limitsEnforced ? 'limitsOff' : 'limitsOn')} icon={<Ruler size={16} aria-hidden />} busy={false}>
              {state.limitsEnforced ? 'Turn limits off' : 'Turn limits on'}
            </SecondaryButton>
            {overCap.length > 0 && (
              <SecondaryButton onClick={() => ask('emailCap')} icon={<Mail size={16} aria-hidden />} busy={false}>
                Email teams over the cap
              </SecondaryButton>
            )}
            {state.limitsEnforced && overLimit.length > 0 && (
              <SecondaryButton onClick={() => ask('emailLimit')} icon={<Mail size={16} aria-hidden />} busy={false}>
                Email teams over a limit
              </SecondaryButton>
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
const teamsWould = (n: number) => `${n} ${n === 1 ? 'team would' : 'teams would'}`;
const playersAwait = (teams: { count: number }[]) => {
  const n = teams.reduce((sum, t) => sum + t.count, 0);
  return `${n} drafted ${n === 1 ? 'player awaits' : 'players await'}`;
};
/** Who each team's email reaches; a team with no manager email is skipped, so say so. */
const recipients = (teams: { teamId: string; teamName: string }[], managers: Record<string, number>): Point[] => [
  ...teams.map((t) => {
    const n = managers[t.teamId] ?? 0;
    return n === 0 ? { ok: false, text: `${t.teamName}: no manager has an email address, so it’s skipped.` } : `${t.teamName}: ${n} ${n === 1 ? 'manager' : 'managers'}`;
  }),
];

/** "2028 and 2029", "2028, 2029, and 2030". */
const joinYears = (years: number[]) => (years.length <= 2 ? years.join(' and ') : `${years.slice(0, -1).join(', ')}, and ${years[years.length - 1]}`);

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs font-semibold text-slate-500">{label}</dt>
      <dd className="mt-0.5 text-sm font-bold text-slate-900">{value}</dd>
    </div>
  );
}

function Summary({ ok, children }: { ok: boolean; children: ReactNode }) {
  return (
    <p className="mt-1 flex items-center gap-1.5 text-sm text-slate-700">
      {ok ? <CheckCircle2 size={16} className="shrink-0 text-emerald-600" aria-hidden /> : <AlertTriangle size={16} className="shrink-0 text-amber-600" aria-hidden />}
      {children}
    </p>
  );
}

function Confirm(props: {
  title: string;
  points: Point[];
  toggles?: { label: string; checked: boolean; onChange: (v: boolean) => void }[];
  /** The email one team will get, word for word. */
  preview?: Notice;
  previewTeam?: string;
  emailLabel: string | null;
  sendEmail: boolean;
  setSendEmail: (v: boolean) => void;
  action: string;
  icon: ReactNode;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-4">
      <p className="text-sm font-bold text-amber-950">{props.title}</p>
      <ul className="space-y-1.5 text-sm text-amber-950">
        {props.points
          .filter((p): p is Exclude<Point, false> => Boolean(p))
          .map((p) => {
            const text = typeof p === 'string' ? p : p.text;
            const Icon = typeof p === 'string' ? null : p.ok ? CheckCircle2 : AlertTriangle;
            return (
              <li key={text} className="flex gap-1.5">
                {Icon ? (
                  <Icon
                    size={16}
                    className={`mt-0.5 shrink-0 ${typeof p !== 'string' && p.ok ? 'text-emerald-700' : 'text-amber-700'}`}
                    aria-label={typeof p !== 'string' && p.ok ? 'Done' : 'Check'}
                  />
                ) : (
                  <span className="w-4 shrink-0 text-center" aria-hidden>
                    •
                  </span>
                )}
                <span>{text}</span>
              </li>
            );
          })}
      </ul>
      {props.preview && (
        <div className="rounded-lg border border-amber-200 bg-white p-3 text-sm text-slate-800">
          <p className="text-xs font-semibold text-slate-500">What {props.previewTeam} gets</p>
          <p className="mt-1 font-bold">{props.preview.subject}</p>
          <p className="mt-1">{props.preview.problem}</p>
          <p className="mt-1">{props.preview.action}</p>
        </div>
      )}
      {props.toggles?.map((t) => (
        <label key={t.label} className="flex min-h-10 cursor-pointer items-center gap-2 text-sm font-semibold text-amber-950">
          <input type="checkbox" checked={t.checked} onChange={(e) => t.onChange(e.target.checked)} className="h-5 w-5 rounded border-slate-300" />
          {t.label}
        </label>
      ))}
      {props.emailLabel && (
        <label className="flex min-h-10 cursor-pointer items-center gap-2 text-sm text-amber-950">
          <input type="checkbox" checked={props.sendEmail} onChange={(e) => props.setSendEmail(e.target.checked)} className="h-5 w-5 rounded border-slate-300" />
          {props.emailLabel}
        </label>
      )}
      <div className="flex flex-wrap gap-2">
        <PrimaryButton onClick={props.onConfirm} icon={props.busy ? <Loader2 size={16} className="animate-spin" /> : props.icon} disabled={props.busy}>
          {props.action}
        </PrimaryButton>
        <button
          type="button"
          disabled={props.busy}
          onClick={props.onCancel}
          className="h-10 rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}

function PrimaryButton({ onClick, icon, disabled, children }: { onClick: () => void; icon: ReactNode; disabled?: boolean; children: ReactNode }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="flex h-10 items-center gap-2 rounded-lg bg-blue-600 px-4 text-sm font-bold text-white hover:bg-blue-700 disabled:bg-slate-300"
    >
      {icon}
      {children}
    </button>
  );
}

function SecondaryButton({ onClick, icon, busy, children }: { onClick: () => void; icon: ReactNode; busy: boolean; children: ReactNode }) {
  return (
    <button
      type="button"
      disabled={busy}
      onClick={onClick}
      className="flex h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:text-slate-400"
    >
      {busy ? <Loader2 size={16} className="animate-spin" /> : icon}
      {children}
    </button>
  );
}
