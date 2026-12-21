// Every action that changes trades, or moves a player a trade might hold, runs through
// tradeTransaction, one at a time (PLAN T5). Locking the trade's own row would stop a
// double approval, but not two different offers for the same player sent together. In a
// 16-team league, waiting a moment for another manager's action costs nothing.
import { TradeStatus, type Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { recomputeLocks, tradeLockIds } from './locks';

/** Any fixed number, as long as nothing else in this database uses it. */
const TRADE_LOCK_KEY = 20261221;

const overdue = (now: Date) => ({ status: TradeStatus.PENDING, expiresAt: { lte: now } }) satisfies Prisma.TradeWhereInput;

/** Mark overdue offers EXPIRED and release their locks. Only call it while holding the trade lock. */
async function expireOverdue(tx: Prisma.TransactionClient, now: Date): Promise<number> {
  const trades = await tx.trade.findMany({ where: overdue(now), include: { assets: true, approvals: true } });
  if (trades.length === 0) return 0;

  await tx.trade.updateMany({
    where: { id: { in: trades.map((t) => t.id) } },
    data: { status: TradeStatus.EXPIRED, closedAt: now },
  });
  const ids = trades.map((t) => tradeLockIds(t));
  await recomputeLocks(
    tx,
    { playerIds: ids.flatMap((i) => [...i.playerIds]), pickIds: ids.flatMap((i) => [...i.pickIds]) },
    now,
  );
  return trades.length;
}

/**
 * Run `action` in a transaction that waits its turn behind any other trade action, with
 * overdue offers already expired. If `action` throws, everything rolls back, including
 * the expiring; the next page load does that again.
 */
export function tradeTransaction<T>(now: Date, action: (tx: Prisma.TransactionClient, expired: number) => Promise<T>): Promise<T> {
  return prisma.$transaction(
    async (tx) => {
      // Released automatically when the transaction ends. Each query after this sees
      // everything the previous holder committed.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${TRADE_LOCK_KEY}::bigint)`;
      return action(tx, await expireOverdue(tx, now));
    },
    // The default 5 seconds would have to cover the wait as well as the work.
    { maxWait: 5_000, timeout: 15_000 },
  );
}

/** Expire overdue offers. Runs on page loads, so it takes no lock unless there is something to do. */
export async function expireStaleTrades(now: Date = new Date()): Promise<number> {
  if ((await prisma.trade.count({ where: overdue(now) })) === 0) return 0;
  return tradeTransaction(now, async (_tx, expired) => expired);
}
