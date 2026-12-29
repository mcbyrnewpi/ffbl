// src/components/admin/StandingsManager.tsx
// Enter a season's standings (PLAN RH11). Each team gets a season rank (after the regular season)
// and, once the playoffs are done, a final rank. The draft order uses final ranks when every team
// has one. The rules are in server/season/standings.ts; saving is all or nothing.
'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertTriangle, Calendar, CheckCircle2, ListOrdered, Loader2, Save } from 'lucide-react';
import type { SeasonDivisions } from '@/server/season/divisions-save';
import { autoRank, rankProblems, type StandingInput } from '@/server/season/standings';
import DivisionsEditor from './DivisionsEditor';

type Row = { teamId: string; teamName: string; division: string; wins: string; losses: string; ties: string; regularSeasonRank: string; finalRank: string; isPlayoffTeam: boolean };
type Saved = { teamId: string; division: string | null; wins: number; losses: number; ties: number; regularSeasonRank: number; finalRank: number | null; isPlayoffTeam: boolean };
type Message = { kind: 'ok' | 'error' | 'note'; text: string };

const FIRST_YEAR = 2015;
const num = (v: string) => (v.trim() === '' ? null : Number(v));
const toInput = (r: Row): StandingInput => ({
  teamId: r.teamId,
  teamName: r.teamName,
  division: r.division.trim() || null,
  wins: num(r.wins) ?? 0,
  losses: num(r.losses) ?? 0,
  ties: num(r.ties) ?? 0,
  regularSeasonRank: num(r.regularSeasonRank),
  finalRank: num(r.finalRank),
  isPlayoffTeam: r.isPlayoffTeam,
});
const bySeasonRank = (rows: Row[]) =>
  [...rows].sort((a, b) => (num(a.regularSeasonRank) ?? Infinity) - (num(b.regularSeasonRank) ?? Infinity) || a.teamName.localeCompare(b.teamName));

async function fetchYear(year: number | null) {
  const [standingsRes, teamsRes] = await Promise.all([fetch(`/api/admin/standings${year ? `?year=${year}` : ''}`), fetch('/api/teams')]);
  if (!standingsRes.ok || !teamsRes.ok) throw new Error('Could not load standings.');
  const data: { year: number; standings: Saved[]; divisions: SeasonDivisions } = await standingsRes.json();
  const teams: { id: string; name: string }[] = await teamsRes.json();
  const saved = new Map(data.standings.map((s) => [s.teamId, s]));
  const rows = teams.map((t): Row => {
    const s = saved.get(t.id);
    return {
      teamId: t.id,
      teamName: t.name,
      division: s?.division ?? data.divisions.byTeam[t.id] ?? '',
      wins: String(s?.wins ?? 0),
      losses: String(s?.losses ?? 0),
      ties: String(s?.ties ?? 0),
      regularSeasonRank: s ? String(s.regularSeasonRank) : '',
      finalRank: s?.finalRank != null ? String(s.finalRank) : '',
      isPlayoffTeam: s?.isPlayoffTeam ?? false,
    };
  });
  return { year: data.year, rows: bySeasonRank(rows), divisions: data.divisions.names };
}

export default function StandingsManager() {
  const router = useRouter();
  const [year, setYear] = useState<number | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [divisions, setDivisions] = useState<string[]>([]);
  const [fetching, setFetching] = useState(true);
  const [saving, setSaving] = useState(false);
  const [tried, setTried] = useState(false);
  const [message, setMessage] = useState<Message | null>(null);

  const load = useCallback((requested: number | null) => {
    setFetching(true);
    setMessage(null);
    setTried(false);
    fetchYear(requested)
      .then((data) => {
        setYear(data.year);
        setRows(data.rows);
        setDivisions(data.divisions);
      })
      .catch((err: Error) => setMessage({ kind: 'error', text: err.message }))
      .finally(() => setFetching(false));
  }, []);

  useEffect(() => {
    fetchYear(null)
      .then((data) => {
        setYear(data.year);
        setRows(data.rows);
        setDivisions(data.divisions);
      })
      .catch((err: Error) => setMessage({ kind: 'error', text: err.message }))
      .finally(() => setFetching(false));
  }, []);

  const problems = useMemo(() => rankProblems(rows.map(toInput)), [rows]);
  const years = year ? Array.from({ length: Math.max(year, new Date().getFullYear()) + 1 - FIRST_YEAR + 1 }, (_, i) => FIRST_YEAR + i).reverse() : [];

  const change = (teamId: string, field: keyof Row, value: string | boolean) => setRows((prev) => prev.map((r) => (r.teamId === teamId ? { ...r, [field]: value } : r)));

  const handleAutoRank = () => {
    const { rows: ranked, ties } = autoRank(rows.map(toInput));
    const rank = new Map(ranked.map((r) => [r.teamId, r.regularSeasonRank]));
    setRows(bySeasonRank(rows.map((r) => ({ ...r, regularSeasonRank: String(rank.get(r.teamId)) }))));
    setMessage(
      ties.length
        ? { kind: 'note', text: `Ranked by win %, then wins, then fewest losses. Still tied, so check the order: ${ties.map((t) => t.join(' and ')).join('; ')}.` }
        : { kind: 'ok', text: 'Ranked by win %, then wins, then fewest losses. Save to keep it.' },
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (problems.length || !year) return;
    setSaving(true);
    setMessage(null);
    try {
      const res = await fetch('/api/admin/standings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ year, standings: rows.map(toInput) }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'Could not save the standings.');
      setMessage({ kind: 'ok', text: `${year} standings saved.` });
      setTried(false);
      router.refresh();
    } catch (err) {
      setMessage({ kind: 'error', text: (err as Error).message });
    } finally {
      setSaving(false);
    }
  };

  const input = 'w-full rounded-lg border border-slate-300 bg-white p-2 text-center font-bold text-slate-900 outline-none transition-all focus:border-blue-500 focus:ring-2';
  const th = 'px-2 py-3 text-xs font-black uppercase tracking-widest text-slate-500';
  const showProblems = tried && problems.length > 0;

  return (
    <form onSubmit={handleSubmit} className="max-w-5xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="flex flex-col justify-between gap-4 border-b border-slate-100 bg-slate-50 px-6 py-4 sm:flex-row sm:items-center">
        <div className="flex items-center gap-3">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-blue-100">
            <ListOrdered size={16} className="text-blue-600" />
          </div>
          <div>
            <h2 className="font-black uppercase tracking-tight text-slate-900">League Standings</h2>
            <p className="mt-0.5 text-xs font-medium text-slate-500">Season rank is the order after the regular season. Final rank is the finish after the playoffs.</p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <label className="flex items-center overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
            <span className="border-r border-slate-200 bg-slate-50 py-2.5 pl-3 pr-2">
              <Calendar size={14} className="text-slate-400" aria-hidden />
              <span className="sr-only">Season</span>
            </span>
            <select
              value={year ?? ''}
              onChange={(e) => load(Number(e.target.value))}
              disabled={fetching}
              className="min-h-10 cursor-pointer bg-transparent py-1.5 pl-2 pr-8 text-sm font-bold text-slate-700 outline-none disabled:opacity-50"
            >
              {years.map((y) => (
                <option key={y} value={y}>
                  {y} season
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            onClick={handleAutoRank}
            disabled={fetching}
            className="min-h-10 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-600 shadow-sm transition-all hover:border-blue-200 hover:text-blue-600 disabled:opacity-50"
          >
            Auto-rank season by win %
          </button>
        </div>
      </div>

      {year && !fetching && (
        <DivisionsEditor
          key={year}
          year={year}
          names={divisions}
          onSaved={(names, renames) => {
            setDivisions(names);
            setRows((prev) => prev.map((r) => (renames.has(r.division) ? { ...r, division: renames.get(r.division)! } : r)));
          }}
        />
      )}

      <div className="relative overflow-x-auto p-4">
        {fetching && (
          <div className="absolute inset-0 z-10 flex items-center justify-center bg-white/80 backdrop-blur-sm">
            <Loader2 className="animate-spin text-blue-600" size={32} />
          </div>
        )}
        <table className="w-full min-w-[860px] border-collapse text-left">
          <thead>
            <tr className="border-b border-slate-200">
              <th className={`${th} w-20 text-center`}>Season rank</th>
              <th className={`${th} w-20 text-center`}>Final rank</th>
              <th className={`${th} w-48 px-4`}>Franchise</th>
              <th className={`${th} w-44`}>Division</th>
              <th className={`${th} w-20 text-center`}>W</th>
              <th className={`${th} w-20 text-center`}>L</th>
              <th className={`${th} w-20 text-center`}>T</th>
              <th className={`${th} w-24 text-center`}>Playoffs</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((team) => (
              <tr key={team.teamId} className="transition-colors hover:bg-slate-50">
                {(['regularSeasonRank', 'finalRank'] as const).map((field) => (
                  <td key={field} className="px-2 py-3 text-center">
                    <input
                      type="number"
                      min={1}
                      max={rows.length}
                      value={team[field]}
                      placeholder="–"
                      aria-label={`${team.teamName} ${field === 'finalRank' ? 'final' : 'season'} rank`}
                      onChange={(e) => change(team.teamId, field, e.target.value)}
                      className={`${input} mx-auto w-16`}
                    />
                  </td>
                ))}
                <td className="px-4 py-3 font-bold text-slate-900">{team.teamName}</td>
                <td className="px-2 py-3">
                  <select
                    value={team.division}
                    aria-label={`${team.teamName} division`}
                    onChange={(e) => change(team.teamId, 'division', e.target.value)}
                    className={`${input} min-h-10 text-left text-sm font-medium`}
                  >
                    <option value="">{divisions.length ? 'Choose…' : 'Add divisions above'}</option>
                    {divisions.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </td>
                {(['wins', 'losses', 'ties'] as const).map((field) => (
                  <td key={field} className="px-2 py-3 text-center">
                    <input
                      type="number"
                      min={0}
                      value={team[field]}
                      aria-label={`${team.teamName} ${field}`}
                      onChange={(e) => change(team.teamId, field, e.target.value)}
                      className={`${input} mx-auto w-16`}
                    />
                  </td>
                ))}
                <td className="px-2 py-3 text-center">
                  <input
                    type="checkbox"
                    checked={team.isPlayoffTeam}
                    aria-label={`${team.teamName} made the playoffs`}
                    onChange={(e) => change(team.teamId, 'isPlayoffTeam', e.target.checked)}
                    className="h-5 w-5 cursor-pointer rounded border border-slate-300 text-blue-600"
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="space-y-3 border-t border-slate-100 bg-slate-50 p-4">
        {showProblems && (
          <div role="alert" className="flex gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
            <AlertTriangle size={18} className="mt-0.5 shrink-0" aria-hidden />
            <div>
              <p className="font-bold">Not saved yet. Fix these first:</p>
              <ul className="mt-1 list-disc pl-5">
                {problems.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </div>
          </div>
        )}
        {message && !showProblems && (
          <p
            role="status"
            className={`flex gap-2 rounded-lg border p-3 text-sm ${message.kind === 'ok' ? 'border-emerald-300 bg-emerald-50 text-emerald-900' : message.kind === 'note' ? 'border-amber-300 bg-amber-50 text-amber-900' : 'border-red-300 bg-red-50 text-red-900'}`}
          >
            {message.kind === 'ok' ? <CheckCircle2 size={18} className="mt-0.5 shrink-0" aria-hidden /> : <AlertTriangle size={18} className="mt-0.5 shrink-0" aria-hidden />}
            {message.text}
          </p>
        )}
        <button
          type="submit"
          disabled={saving || fetching}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 py-3 font-bold text-white shadow-sm transition-all hover:bg-blue-700 disabled:bg-slate-300"
        >
          {saving ? <Loader2 className="animate-spin" size={18} /> : <Save size={18} />}
          {saving ? 'Saving...' : `Save ${year ?? ''} standings`}
        </button>
      </div>
    </form>
  );
}
