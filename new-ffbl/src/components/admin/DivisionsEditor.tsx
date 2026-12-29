// Name a season's divisions (owner, 2026-12-29). Lives above the standings table; each team then
// picks one from a dropdown. Rules are in server/season/divisions.ts.
'use client';

import { useState } from 'react';
import { AlertTriangle, CheckCircle2, Loader2, Plus, Save, Trash2 } from 'lucide-react';
import { MAX_DIVISIONS, MAX_DIVISION_NAME } from '@/server/season/divisions';

type Item = { key: number; from: string | null; name: string };
type Props = { year: number; names: string[]; onSaved: (names: string[], renames: Map<string, string>) => void };

let nextKey = 0;
const itemsFrom = (names: string[]): Item[] => names.map((name) => ({ key: nextKey++, from: name, name }));

export default function DivisionsEditor(props: Props) {
  // Keyed by year in the parent, so another year starts over from its saved list.
  const [items, setItems] = useState<Item[]>(() => itemsFrom(props.names));
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const dirty = items.length !== props.names.length || items.some((it, i) => it.from !== props.names[i] || it.name !== props.names[i]);
  const set = (key: number, name: string) => setItems((prev) => prev.map((it) => (it.key === key ? { ...it, name } : it)));

  const save = async () => {
    setSaving(true);
    setMessage(null);
    try {
      const res = await fetch('/api/admin/divisions', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ year: props.year, divisions: items.map(({ from, name }) => ({ from, name })) }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'Could not save the divisions.');
      const renames = new Map(items.filter((it) => it.from !== null && it.from !== it.name.trim()).map((it) => [it.from!, it.name.trim()]));
      setItems(itemsFrom(body.names));
      setMessage({ ok: true, text: `${props.year} divisions saved.` });
      props.onSaved(body.names, renames);
    } catch (err) {
      setMessage({ ok: false, text: (err as Error).message });
    } finally {
      setSaving(false);
    }
  };

  return (
    <section aria-labelledby="divisions-heading" className="space-y-3 border-b border-slate-100 px-6 py-4">
      <div>
        <h3 id="divisions-heading" className="text-sm font-bold text-slate-900">
          {props.year} divisions
        </h3>
        <p className="text-xs text-slate-500">Name them once a season; each team then picks one below. Renaming one moves its teams with it.</p>
      </div>
      <ul className="grid gap-2 sm:grid-cols-2">
        {items.map((it, i) => (
          <li key={it.key} className="flex items-center gap-2">
            <input
              value={it.name}
              maxLength={MAX_DIVISION_NAME}
              placeholder="Division name"
              aria-label={`Division ${i + 1} name`}
              onChange={(e) => set(it.key, e.target.value)}
              className="min-h-10 flex-1 rounded-lg border border-slate-300 bg-white px-3 text-sm font-medium text-slate-900 outline-none focus:border-blue-500 focus:ring-2"
            />
            <button
              type="button"
              onClick={() => setItems((prev) => prev.filter((x) => x.key !== it.key))}
              aria-label={`Remove ${it.name || `division ${i + 1}`}`}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:border-red-200 hover:text-red-600"
            >
              <Trash2 size={16} aria-hidden />
            </button>
          </li>
        ))}
      </ul>
      {items.length === 0 && <p className="text-sm text-slate-500">No divisions yet for {props.year}.</p>}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setItems((prev) => [...prev, { key: nextKey++, from: null, name: '' }])}
          disabled={items.length >= MAX_DIVISIONS}
          className="flex min-h-10 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-sm font-bold text-slate-700 hover:border-blue-200 hover:text-blue-600 disabled:opacity-50"
        >
          <Plus size={16} aria-hidden />
          Add division
        </button>
        <button
          type="button"
          onClick={save}
          disabled={!dirty || saving}
          className="flex min-h-10 items-center gap-1.5 rounded-lg bg-blue-600 px-3 text-sm font-bold text-white hover:bg-blue-700 disabled:bg-slate-300"
        >
          {saving ? <Loader2 size={16} className="animate-spin" aria-hidden /> : <Save size={16} aria-hidden />}
          Save divisions
        </button>
        {dirty && !saving && <span className="text-xs font-semibold text-amber-800">Unsaved changes</span>}
      </div>
      {message && (
        <p role="status" className={`flex items-center gap-2 text-sm ${message.ok ? 'text-emerald-800' : 'text-red-800'}`}>
          {message.ok ? <CheckCircle2 size={16} aria-hidden /> : <AlertTriangle size={16} aria-hidden />}
          {message.text}
        </p>
      )}
    </section>
  );
}
