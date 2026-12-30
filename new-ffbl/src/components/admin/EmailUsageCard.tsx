// How much email the league sends against Resend's free daily cap, and whether Pro would be worth
// it (PLAN 6.2; owner, 2026-12-30: stay free unless the cap starts refusing mail). Rules in
// server/email-usage.ts.
'use client';

import { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Eye, Mail } from 'lucide-react';
import type { EmailUsage } from '@/server/email-usage';

type Usage = EmailUsage & { message: string };

// The sentence says it all; the icon and tint only back it up.
const ADVICE = {
  ok: { Icon: CheckCircle2, tone: 'border-slate-200 bg-slate-50 text-slate-700' },
  watch: { Icon: Eye, tone: 'border-amber-200 bg-amber-50 text-amber-900' },
  upgrade: { Icon: AlertTriangle, tone: 'border-red-200 bg-red-50 text-red-900' },
} as const;

export default function EmailUsageCard() {
  const [usage, setUsage] = useState<Usage | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    fetch('/api/admin/email-usage')
      .then((res) => (res.ok ? res.json() : Promise.reject(res.status)))
      .then(setUsage)
      .catch(() => setFailed(true));
  }, []);

  const advice = usage ? ADVICE[usage.advice] : null;
  const share = usage ? Math.min(100, Math.round((usage.today.sent / usage.cap) * 100)) : 0;

  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm" aria-labelledby="email-usage">
      <div className="flex items-center gap-3 border-b border-slate-100 bg-slate-50 px-6 py-4">
        <Mail size={18} className="text-blue-500" aria-hidden />
        <h2 id="email-usage" className="font-black uppercase tracking-tight text-slate-800">
          Emails
        </h2>
      </div>

      <div className="space-y-4 p-6">
        {failed && <p className="text-sm text-slate-600">Couldn&apos;t load email usage.</p>}
        {!usage && !failed && <p className="text-sm text-slate-500">Loading…</p>}
        {usage && advice && (
          <>
            <div>
              <p className="text-sm font-bold text-slate-900">
                Today: {usage.today.sent} of {usage.cap}
                {usage.today.failed > 0 && <span className="font-semibold text-slate-600"> ({usage.today.failed} refused)</span>}
              </p>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100" role="presentation">
                <div className="h-full rounded-full bg-blue-500" style={{ width: `${share}%` }} />
              </div>
              <p className="mt-2 text-xs text-slate-500">Resend&apos;s free plan allows {usage.cap} a day, each recipient counting once. The day resets at midnight UTC.</p>
            </div>

            <p className="text-sm text-slate-700">
              Last 30 days: {usage.last30.sent} sent
              {usage.last30.failed > 0 ? `, ${usage.last30.failed} refused` : ''}
              {usage.busiest ? `. Busiest day: ${usage.busiest.sent}.` : '.'}
            </p>

            <div className={`flex items-start gap-2 rounded-xl border px-4 py-3 text-sm ${advice.tone}`}>
              <advice.Icon size={16} className="mt-0.5 shrink-0" aria-hidden />
              <p>{usage.message}</p>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
