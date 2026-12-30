// POST /api/admin/sync-players: the commissioner's "Sync Players". See server/mlb/sync.ts.
import { NextResponse } from 'next/server';
import { requireCommish } from '@/server/auth';
import { route } from '@/server/http';
import { syncPlayers } from '@/server/mlb/sync';

// About 13 MLB requests a second apart, plus the writes: allow up to 5 minutes.
export const maxDuration = 300;

export const POST = route(async () => {
  const viewer = await requireCommish();
  const r = await syncPlayers(viewer.id);
  const extras = [
    r.retired && `${r.retired} newly retired`,
    r.unretired && `${r.unretired} back from retirement`,
    r.missing && `${r.missing} not found at MLB`,
    r.failed && `${r.failed} not reached (MLB failed; run it again)`,
  ].filter(Boolean);
  return NextResponse.json({ success: true, message: `Sync complete. Updated ${r.updated} profiles${extras.length ? `: ${extras.join(', ')}` : ''}.`, ...r });
});
