// Which pick is on the clock. Picks are made in overall order (owner, 2026-12-23), so the
// clock is the earliest unused pick by `pickNumber`. Until the commissioner sets the order
// after the lottery, some picks have no number and there is no clock. A forfeited pick
// keeps its slot on the board, but the clock skips it.
export type BoardPick = { id: string; pickNumber: number | null; playerId: string | null; forfeitedAt: Date | null };

export type ClockState<T extends BoardPick> = { kind: 'unordered' } | { kind: 'complete' } | { kind: 'on'; pick: T };

export function clockState<T extends BoardPick>(picks: T[]): ClockState<T> {
  if (picks.length === 0 || picks.some((p) => p.pickNumber === null)) return { kind: 'unordered' };
  const next = picks.filter((p) => !p.playerId && !p.forfeitedAt).sort((a, b) => a.pickNumber! - b.pickNumber!)[0];
  return next ? { kind: 'on', pick: next } : { kind: 'complete' };
}
