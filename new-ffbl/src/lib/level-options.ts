// Client-side access to /api/players/level-options.
import type { LevelOption } from '@/server/roster/eligibility';

/** Level options for many players, a hundred at a time (the endpoint's limit). */
export async function fetchLevelOptions(ids: string[]): Promise<Record<string, LevelOption[]>> {
  const result: Record<string, LevelOption[]> = {};
  for (let i = 0; i < ids.length; i += 100) {
    const res = await fetch(`/api/players/level-options?ids=${ids.slice(i, i + 100).map(encodeURIComponent).join(',')}`);
    if (!res.ok) throw new Error('Failed to load level options');
    Object.assign(result, (await res.json()).options);
  }
  return result;
}
