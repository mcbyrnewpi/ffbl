// How screens show expiry. The stored status can lag behind `expiresAt` (see
// expireStaleTrades), so screens derive what they show instead of trusting the row.
import { isLive } from './locks';

export const displayStatus = <S extends string>(trade: { status: S; expiresAt: Date | null }, now: Date): S | 'EXPIRED' =>
  trade.status === 'PENDING' && !isLive(trade, now) ? 'EXPIRED' : trade.status;

const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'}`;

/** Time until `expiresAt`, in its largest whole unit: "3 days", "5 hours", "12 minutes". */
export function timeLeft(expiresAt: Date, now: Date): string {
  const minutes = Math.floor((expiresAt.getTime() - now.getTime()) / 60_000);
  if (minutes < 1) return 'under a minute';
  if (minutes < 60) return plural(minutes, 'minute');
  if (minutes < 24 * 60) return plural(Math.floor(minutes / 60), 'hour');
  return plural(Math.floor(minutes / (24 * 60)), 'day');
}
