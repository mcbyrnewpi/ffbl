// The one place a Transaction is written (PLAN DB1): roster moves (server/roster/service.ts),
// trades and their corresponding moves (server/trades), the player sync's retirements, and
// the draft. Each entry says who made the move and the player's team, level and status before
// and after, so history (and the R4 demotion rules) can be read from columns, not from `details`.
import type { Level, Prisma, Status, TransType } from '@prisma/client';

export type Side = { teamId?: string | null; level?: Level | null; status?: Status | null };

export type LogEntry = {
  type: TransType;
  /** The team whose history this belongs to. */
  teamId: string | null;
  details: string;
  playerId?: string;
  draftPickId?: string;
  tradeId?: string;
  /** The user who made the move; null or left out for the system (the MLB sync). */
  actorUserId?: string | null;
  from?: Side | null;
  to?: Side | null;
  /** When the move counts from, if not now (a backdated 60-day IL stint). */
  effectiveAt?: Date | null;
};

export function transactionData(e: LogEntry): Prisma.TransactionUncheckedCreateInput {
  return {
    type: e.type,
    playerId: e.playerId ?? null,
    draftPickId: e.draftPickId ?? null,
    tradeId: e.tradeId ?? null,
    teamId: e.teamId,
    actorUserId: e.actorUserId ?? null,
    fromTeamId: e.from?.teamId ?? null,
    toTeamId: e.to?.teamId ?? null,
    fromLevel: e.from?.level ?? null,
    toLevel: e.to?.level ?? null,
    fromStatus: e.from?.status ?? null,
    toStatus: e.to?.status ?? null,
    effectiveAt: e.effectiveAt ?? null,
    details: e.details,
  };
}

export const logTransaction = (tx: Prisma.TransactionClient, entry: LogEntry) => tx.transaction.create({ data: transactionData(entry) });
