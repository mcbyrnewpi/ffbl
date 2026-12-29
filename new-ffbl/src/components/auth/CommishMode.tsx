// Commissioner mode in the browser (PLAN 5c; rules in lib/commish-mode.ts). The root layout reads
// the cookie and passes it in, so the first render already matches the server's.
'use client';

import { createContext, useContext, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { ShieldAlert } from 'lucide-react';
import type { Role } from '@prisma/client';
import { commishModeCookie } from '@/lib/commish-mode';
import { isCommish } from '@/server/roles';

export type TeamOption = { id: string; name: string };
type Mode = { on: boolean; setOn: (on: boolean) => void; teams: TeamOption[] };
const CommishModeContext = createContext<Mode>({ on: false, setOn: () => {}, teams: [] });

/** `teams`: every team, sent only while the mode is on, for the add menus' team picker (5c.1). */
export function CommishModeProvider({ initialOn, teams, children }: { initialOn: boolean; teams: TeamOption[]; children: React.ReactNode }) {
  const router = useRouter();
  const [on, setState] = useState(initialOn);
  const setOn = (next: boolean) => {
    document.cookie = commishModeCookie(next);
    setState(next);
    router.refresh(); // server-rendered pages re-read the cookie
  };
  return <CommishModeContext.Provider value={{ on, setOn, teams }}>{children}</CommishModeContext.Provider>;
}

/** isCommish: the viewer is a commissioner. actsAsCommish: show them the commissioner's controls now. */
export function useCommishMode() {
  const { data: session } = useSession();
  const role = (session?.user as { role?: Role } | undefined)?.role;
  const { on, setOn, teams } = useContext(CommishModeContext);
  const commish = Boolean(role && isCommish({ role }));
  return { isCommish: commish, on, actsAsCommish: commish && on, setOn, teams };
}

/** The switch, for the side nav. Shown to commissioners only. */
export function CommishModeSwitch() {
  const { isCommish: commish, on, setOn } = useCommishMode();
  if (!commish) return null;
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={() => setOn(!on)}
      className="flex min-h-10 w-full items-center justify-between gap-2 whitespace-nowrap rounded-lg px-3 text-sm font-bold text-slate-700 hover:bg-slate-50"
    >
      Commish Mode
      <span className="flex items-center gap-2">
        <span className="text-xs text-slate-500">{on ? 'On' : 'Off'}</span>
        <span aria-hidden className={`relative h-6 w-10 rounded-full transition-colors ${on ? 'bg-amber-500' : 'bg-slate-300'}`}>
          <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${on ? 'left-[18px]' : 'left-0.5'}`} />
        </span>
      </span>
    </button>
  );
}

/** A reminder across the top of every page while the mode is on. */
export function CommishModeBanner() {
  const { actsAsCommish, setOn } = useCommishMode();
  if (!actsAsCommish) return null;
  return (
    <div role="status" className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-300 bg-amber-50 px-4 py-2 text-sm text-amber-950">
      <span className="flex items-center gap-2 font-semibold">
        <ShieldAlert size={16} aria-hidden />
        Commish Mode is on: you can act for any team.
      </span>
      <button type="button" onClick={() => setOn(false)} className="min-h-10 rounded-lg px-3 font-bold underline hover:bg-amber-100">
        Turn off
      </button>
    </div>
  );
}
