// Player search by name. Shared by the draft, link, Hall of Fame and global searches.
import type { Prisma } from '@prisma/client';

/**
 * Every word has to match a first or last name, so "Gilberto Jimenez" finds him (matching the
 * whole text against either name found nobody, and the draft then offered him as a new MLB player).
 */
export function nameWhere(query: string | null): Prisma.PlayerWhereInput {
  const words = (query ?? '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return {};
  return {
    AND: words.map((w) => ({
      OR: [{ firstName: { contains: w, mode: 'insensitive' as const } }, { lastName: { contains: w, mode: 'insensitive' as const } }],
    })),
  };
}
