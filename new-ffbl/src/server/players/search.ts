// Player search by name. Shared by the draft, link, Hall of Fame and global searches.
import type { Prisma } from '@prisma/client';
import { searchKey } from '@/server/mlb/names';

const either = (w: string): Prisma.PlayerWhereInput[] => [{ firstName: { contains: w, mode: 'insensitive' } }, { lastName: { contains: w, mode: 'insensitive' } }];

/**
 * Every word has to match a first or last name, so "Gilberto Jimenez" finds him (matching the
 * whole text against either name found nobody, and the draft then offered him as a new MLB player).
 * Accents don't matter (owner, 2026-12-30): names follow MLB's spelling, so "garcia" has to find
 * García through `searchName`, and "García" a legacy Garcia through the plain name.
 */
export function nameWhere(query: string | null): Prisma.PlayerWhereInput {
  const words = (query ?? '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return {};
  return {
    AND: words.map((w) => {
      const key = searchKey(w);
      const plain = key && key !== w.toLowerCase() ? either(key) : [];
      return { OR: [...either(w), ...plain, ...(key ? [{ searchName: { contains: key } }] : [])] };
    }),
  };
}
