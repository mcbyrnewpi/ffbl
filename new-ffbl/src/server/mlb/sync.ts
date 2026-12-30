// The commissioner's "Sync Players" (PLAN 6.3): refresh every linked player's MLB profile, and
// retire or unretire players by the shared rules (retired.ts). Only status changes to or from
// RETIRED: a manager's IL or NA choice is never touched. A comeback returns as active with no
// level, so his team places him like a draftee (owner, 2026-12-30). For a rostered player both are
// logged under the commissioner who ran the sync; a free agent's change isn't. Names follow MLB's
// for a link that passes the link check.
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { logTransaction } from '@/server/transactions/log';
import { fetchPeople, PROFILE_HYDRATE } from './client';
import { linkMismatch } from './link-check';
import { mlbName, searchKey } from './names';
import { syncStatusChange } from './retired';

/** IDs per request: ~3,700 linked players in 13 requests, under MLB's URL limit. */
const SYNC_CHUNK = 300;
const PAUSE_MS = 1000;

export type SyncResult = { updated: number; retired: number; unretired: number; missing: number; failed: number };

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function syncPlayers(actorUserId: string | null, opts: { now?: Date; pauseMs?: number } = {}): Promise<SyncResult> {
  const now = opts.now ?? new Date();
  const pauseMs = opts.pauseMs ?? PAUSE_MS;
  const players = await prisma.player.findMany({
    where: { mlbId: { not: null } },
    select: { id: true, mlbId: true, status: true, teamId: true, level: true, firstName: true, lastName: true, birthdate: true },
    orderBy: { mlbId: 'asc' },
  });
  const result: SyncResult = { updated: 0, retired: 0, unretired: 0, missing: 0, failed: 0 };

  for (let i = 0; i < players.length; i += SYNC_CHUNK) {
    const chunk = players.slice(i, i + SYNC_CHUNK);
    let people;
    try {
      people = await fetchPeople(
        chunk.map((p) => p.mlbId as number),
        PROFILE_HYDRATE,
      );
    } catch (err) {
      console.error(`Player sync: a batch of ${chunk.length} failed:`, err);
      result.failed += chunk.length;
      continue;
    }
    const byId = new Map(people.map((p) => [p.id, p]));

    for (const player of chunk) {
      const person = byId.get(player.mlbId as number);
      if (!person) {
        result.missing++;
        continue;
      }
      const data: Prisma.PlayerUpdateInput = { mlbRawData: person };
      // Names follow MLB (owner, 2026-12-30), but only for a link that looks right: a wrong link
      // (PLAN S3b) taking the other player's name would hide it from the link check.
      const names = mlbName(person);
      // A wrong link keeps his own birthdate too: copying the other player's lost D.J. Peters' real one.
      const looksRight = !linkMismatch(player, person);
      Object.assign(data, names && looksRight ? names : { searchName: searchKey(player.firstName, player.lastName) });
      if (person.birthDate && looksRight) data.birthdate = new Date(person.birthDate);
      const change = syncStatusChange(player.status, person, now);
      const from = { teamId: player.teamId, level: player.level, status: player.status };

      await prisma.$transaction(async (tx) => {
        if (change === 'RETIRE') data.status = 'RETIRED';
        if (change === 'UNRETIRE') Object.assign(data, { status: 'ACTIVE', level: null });
        await tx.player.update({ where: { id: player.id }, data });
        // Only a rostered player's retirement or comeback reaches the League Wire (owner, 2026-12-30):
        // a free agent's is housekeeping, and cutover alone retires over a hundred of them.
        const announce = player.teamId !== null;
        if (change === 'RETIRE' && announce) {
          await logTransaction(tx, {
            type: 'RETIRE',
            playerId: player.id,
            teamId: player.teamId,
            actorUserId,
            from,
            to: { ...from, status: 'RETIRED' },
            details: 'Retired (MLB player sync)',
          });
        }
        if (change === 'UNRETIRE' && announce) {
          await logTransaction(tx, {
            type: 'UNRETIRE',
            playerId: player.id,
            teamId: player.teamId,
            actorUserId,
            from,
            to: { teamId: player.teamId, level: null, status: 'ACTIVE' },
            details: 'Back from retirement (MLB player sync)',
          });
        }
      });
      result.updated++;
      if (change === 'RETIRE') result.retired++;
      if (change === 'UNRETIRE') result.unretired++;
    }
    if (i + SYNC_CHUNK < players.length && pauseMs) await sleep(pauseMs); // be polite to MLB
  }
  return result;
}
