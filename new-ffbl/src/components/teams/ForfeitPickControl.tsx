// The commissioner's Dock / Restore control on a team's pick row (5.4b).
'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Ban, RotateCcw } from 'lucide-react';
import Sheet from '@/components/trades/builder/Sheet';

interface Props {
  pickId: string;
  pickName: string;
  forfeited: boolean;
}

export default function ForfeitPickControl({ pickId, pickName, forfeited }: Props) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const send = async (method: 'POST' | 'DELETE') => {
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/draft/picks/${pickId}/forfeit`, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: method === 'POST' ? JSON.stringify({ reason }) : undefined,
    });
    setBusy(false);
    if (!res.ok) {
      setError((await res.json().catch(() => null))?.error ?? 'Something went wrong. Try again.');
      return;
    }
    setOpen(false);
    setReason('');
    router.refresh();
  };

  const button = 'flex h-10 w-fit items-center gap-1.5 rounded-lg border px-3 text-xs font-bold whitespace-nowrap shadow-sm transition-colors';

  if (forfeited) {
    return (
      <div className="flex flex-col items-end gap-1">
        <button type="button" disabled={busy} onClick={() => send('DELETE')} className={`${button} border-slate-200 bg-white text-slate-700 hover:bg-slate-50`}>
          <RotateCcw size={14} aria-hidden="true" /> Restore pick
        </button>
        {error && (
          <p role="alert" className="text-xs text-red-700">
            {error}
          </p>
        )}
      </div>
    );
  }

  return (
    <>
      {/* Quiet on purpose: Trade is the row's main action, and a commissioner-only punishment
          shouldn't be the biggest target on a phone (owner, 2026-12-23). Still 40px tall to tap. */}
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex h-10 items-center gap-1 rounded-lg px-2 text-xs font-semibold whitespace-nowrap text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800"
      >
        <Ban size={13} aria-hidden="true" /> Dock pick
      </button>
      {open && (
        <Sheet
          title={`Dock ${pickName}`}
          onClose={() => setOpen(false)}
          footer={
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setOpen(false)} className="h-11 rounded-lg px-4 text-sm font-semibold text-slate-700 hover:bg-slate-100">
                Cancel
              </button>
              <button
                type="button"
                disabled={busy || !reason.trim()}
                onClick={() => send('POST')}
                className="h-11 rounded-lg bg-slate-900 px-4 text-sm font-semibold text-white hover:bg-slate-800 disabled:bg-slate-300"
              >
                {busy ? 'Docking…' : 'Dock pick'}
              </button>
            </div>
          }
        >
          <div className="space-y-3 px-4 py-4 text-left">
            <p className="text-sm text-slate-700">
              The pick stays on the draft board marked forfeited, with your reason. The clock skips it, it can&apos;t be traded, and any offers that include it are cancelled. You
              can restore it later.
            </p>
            <label htmlFor={`reason-${pickId}`} className="block text-sm font-semibold text-slate-900">
              Reason (shown to the league)
            </label>
            <textarea
              id={`reason-${pickId}`}
              value={reason}
              maxLength={200}
              rows={3}
              onChange={(e) => setReason(e.target.value)}
              className="w-full rounded-lg border border-slate-300 p-3 text-sm text-slate-900 focus:ring-2 focus:ring-blue-500 focus:outline-none"
            />
            {error && (
              <p role="alert" className="text-sm text-red-700">
                {error}
              </p>
            )}
          </div>
        </Sheet>
      )}
    </>
  );
}
