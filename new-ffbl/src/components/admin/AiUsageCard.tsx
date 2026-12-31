// This month's AI spend against the cap (PLAN step 7; owner, 2027-01-01: $10 a month). Rules in
// server/ai/usage.ts.
'use client';

import { useEffect, useState } from 'react';
import { AlertTriangle, Bot, CheckCircle2, Eye } from 'lucide-react';
import { dollars, type AiUsage } from '@/server/ai/usage';

type Usage = AiUsage & { message: string };

// The sentence says it all; the icon and tint only back it up.
const ADVICE = {
  ok: { Icon: CheckCircle2, tone: 'border-slate-200 bg-slate-50 text-slate-700' },
  watch: { Icon: Eye, tone: 'border-amber-200 bg-amber-50 text-amber-900' },
  over: { Icon: AlertTriangle, tone: 'border-red-200 bg-red-50 text-red-900' },
} as const;

export default function AiUsageCard() {
  const [usage, setUsage] = useState<Usage | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    fetch('/api/admin/ai-usage')
      .then((res) => (res.ok ? res.json() : Promise.reject(res.status)))
      .then(setUsage)
      .catch(() => setFailed(true));
  }, []);

  const advice = usage ? ADVICE[usage.advice] : null;
  const share = usage ? Math.min(100, Math.round((usage.spent / usage.cap) * 100)) : 0;

  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm" aria-labelledby="ai-usage">
      <div className="flex items-center gap-3 border-b border-slate-100 bg-slate-50 px-6 py-4">
        <Bot size={18} className="text-blue-500" aria-hidden />
        <h2 id="ai-usage" className="font-black uppercase tracking-tight text-slate-800">
          AI
        </h2>
      </div>

      <div className="space-y-4 p-6">
        {failed && <p className="text-sm text-slate-600">Couldn&apos;t load AI usage.</p>}
        {!usage && !failed && <p className="text-sm text-slate-500">Loading…</p>}
        {usage && advice && (
          <>
            <div>
              <p className="text-sm font-bold text-slate-900">
                This month: {dollars(usage.spent)} of {dollars(usage.cap)}
              </p>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100" role="presentation">
                <div className="h-full rounded-full bg-blue-500" style={{ width: `${share}%` }} />
              </div>
              <p className="mt-2 text-xs text-slate-500">Prepaid through the Vercel AI Gateway. The month resets on the 1st (UTC).</p>
            </div>

            <p className="text-sm text-slate-700">
              {usage.runs} {usage.runs === 1 ? 'call' : 'calls'}
              {usage.failed > 0 ? `, ${usage.failed} failed` : ''}
              {usage.byModel.length > 0 && `: ${usage.byModel.map((m) => `${m.model} ${dollars(m.spent)}`).join(', ')}`}.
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
