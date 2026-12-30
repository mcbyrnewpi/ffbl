// The Commish Center's MLB links card (PLAN 6.4): run the bulk ID matcher, then link what it couldn't
// (owner, 2026-12-30: near matches are suggestions the commissioner confirms) and check links that
// look wrong. Rules in server/mlb/id-match.ts; a link goes through the same PATCH as the roster menu.
'use client';

import { useCallback, useEffect, useState } from 'react';
import { Link2, Loader2, Search } from 'lucide-react';
import MlbLinkModal from '@/components/teams/MLBLinkModal';
import { formatBirthdate } from '@/lib/birthdate';
import type { LinkReviewRow } from '@/server/mlb/id-sync';
import type { Suggestion } from '@/server/mlb/id-match';

type Status = { tone: 'ok' | 'error'; text: string } | null;

const BUTTON = 'inline-flex min-h-10 items-center justify-center gap-2 rounded-lg px-4 text-sm font-semibold transition-colors disabled:opacity-60';
const SECONDARY = `${BUTTON} border border-slate-200 bg-white text-slate-700 hover:bg-slate-50`;

export default function MlbLinksCard() {
  const [rows, setRows] = useState<LinkReviewRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [running, setRunning] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [status, setStatus] = useState<Status>(null);
  const [searching, setSearching] = useState<LinkReviewRow | null>(null);

  const load = useCallback(() => {
    return fetch('/api/admin/mlb-links')
      .then((res) => (res.ok ? res.json() : Promise.reject(res.status)))
      .then((data) => setRows(data.rows))
      .catch(() => setFailed(true));
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const run = async () => {
    setRunning(true);
    setStatus(null);
    try {
      const res = await fetch('/api/admin/mlb-links', { method: 'POST' });
      const data = await res.json();
      setStatus(res.ok ? { tone: 'ok', text: data.message } : { tone: 'error', text: data.error ?? 'The match failed.' });
      await load();
    } catch {
      setStatus({ tone: 'error', text: 'The match failed. Check your connection and try again.' });
    } finally {
      setRunning(false);
    }
  };

  const link = async (row: LinkReviewRow, s: Suggestion) => {
    setBusy(row.playerId);
    setStatus(null);
    try {
      const res = await fetch(`/api/players/${row.playerId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mlbId: s.mlbId }),
      });
      const data = await res.json().catch(() => ({}));
      setStatus(res.ok ? { tone: 'ok', text: `Linked ${row.name} to ${s.fullName.replace(/\.$/, '')}.` } : { tone: 'error', text: data.error ?? `Couldn't link ${row.name}.` });
      if (res.ok) await load();
    } finally {
      setBusy(null);
    }
  };

  const keep = async (row: LinkReviewRow) => {
    setBusy(row.playerId);
    setStatus(null);
    try {
      const res = await fetch('/api/admin/mlb-links', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ playerId: row.playerId }) });
      setStatus(res.ok ? { tone: 'ok', text: `Kept ${row.name}'s link.` } : { tone: 'error', text: `Couldn't keep ${row.name}'s link.` });
      await load();
    } finally {
      setBusy(null);
    }
  };

  const rostered = rows?.filter((r) => r.kind === 'UNLINKED' && r.team) ?? [];
  const wrong = rows?.filter((r) => r.kind === 'MISMATCH') ?? [];
  const freeAgents = rows?.filter((r) => r.kind === 'UNLINKED' && !r.team) ?? [];

  const list = (items: LinkReviewRow[]) => (
    <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
      {items.map((row) => (
        <ReviewRow
          key={row.playerId}
          row={row}
          busy={busy === row.playerId}
          onLink={(s) => link(row, s)}
          onSearch={() => setSearching(row)}
          onKeep={row.kind === 'MISMATCH' ? () => keep(row) : undefined}
        />
      ))}
    </ul>
  );

  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm" aria-labelledby="mlb-links">
      <div className="flex items-center gap-3 border-b border-slate-100 bg-slate-50 px-6 py-4">
        <Link2 size={18} className="text-blue-500" aria-hidden />
        <h2 id="mlb-links" className="font-black uppercase tracking-tight text-slate-800">
          MLB links
        </h2>
      </div>

      <div className="space-y-5 p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-slate-600">A player needs an MLB link before he can move to a minor league level.</p>
          <button onClick={run} disabled={running} className={`${BUTTON} shrink-0 bg-blue-600 text-white hover:bg-blue-700`}>
            {running ? <Loader2 size={16} className="animate-spin" aria-hidden /> : <Link2 size={16} aria-hidden />}
            {running ? 'Matching… about a minute' : 'Match MLB IDs'}
          </button>
        </div>

        <div role="status" aria-live="polite">
          {status && (
            <p className={`rounded-xl border px-4 py-3 text-sm ${status.tone === 'ok' ? 'border-slate-200 bg-slate-50 text-slate-700' : 'border-red-200 bg-red-50 text-red-900'}`}>
              {status.tone === 'error' && <span className="font-semibold">Not done: </span>}
              {status.text}
            </p>
          )}
        </div>

        {failed && <p className="text-sm text-slate-600">Couldn&apos;t load the players to link.</p>}
        {!rows && !failed && <p className="text-sm text-slate-500">Loading…</p>}
        {rows && (
          <>
            <div className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">On a roster ({rostered.length})</h3>
              {rostered.length ? list(rostered) : <p className="text-sm text-slate-600">Every rostered player is linked.</p>}
            </div>

            {wrong.length > 0 && (
              <div className="space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Links to check ({wrong.length})</h3>
                {list(wrong)}
              </div>
            )}

            {freeAgents.length > 0 && (
              <details className="group space-y-2">
                <summary className="flex min-h-10 cursor-pointer items-center text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Free agents ({freeAgents.length})
                </summary>
                {list(freeAgents)}
              </details>
            )}
          </>
        )}
      </div>

      {searching && (
        <MlbLinkModal
          // The modal reads `id`; the review row calls it `playerId`.
          player={{ ...searching, id: searching.playerId, positions: searching.positions.map((abbrev) => ({ abbrev })), team: searching.team ? { name: searching.team } : null }}
          isOpen
          onClose={() => setSearching(null)}
          onSuccess={() => {
            setStatus({ tone: 'ok', text: `Linked ${searching.name}.` });
            load();
          }}
        />
      )}
    </section>
  );
}

function ReviewRow({ row, busy, onLink, onSearch, onKeep }: { row: LinkReviewRow; busy: boolean; onLink: (s: Suggestion) => void; onSearch: () => void; onKeep?: () => void }) {
  const born = formatBirthdate(row.birthdate);
  const facts = [
    row.positions.join('/'),
    row.team && `${row.team}${row.level ? ` (${row.level})` : ''}`,
    born ? `born ${born}` : 'no birthdate on record',
    row.mlbId && `linked to MLB #${row.mlbId}`,
  ].filter(Boolean);
  return (
    <li className="space-y-3 px-4 py-3">
      <div>
        <p className="font-semibold text-slate-900">{row.name}</p>
        <p className="text-xs text-slate-500">{facts.join(' · ')}</p>
        <p className="mt-1 text-sm text-slate-700">{row.note}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {row.suggestions.map((s) => (
          <button key={s.mlbId} onClick={() => onLink(s)} disabled={busy} className={`${SECONDARY} h-auto py-2 text-left`}>
            <Link2 size={14} className="shrink-0 text-blue-600" aria-hidden />
            <span>
              Link to <span className="font-bold">{s.fullName}</span>
              <span className="block text-xs font-normal text-slate-500">
                {[s.position, s.birthDate ? `born ${formatBirthdate(s.birthDate)}` : null, s.why].filter(Boolean).join(' · ')}
              </span>
            </span>
          </button>
        ))}
        <button onClick={onSearch} disabled={busy} className={SECONDARY}>
          <Search size={14} aria-hidden />
          Search MLB
        </button>
        {onKeep && (
          <button onClick={onKeep} disabled={busy} className={SECONDARY}>
            Keep link
          </button>
        )}
      </div>
    </li>
  );
}
