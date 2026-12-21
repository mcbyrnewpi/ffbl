// What a team is told when a fully approved trade is held for its moves. Pure, so the
// wording and the cutoff (24 hours, or the trade deadline if that comes first) are tested.

const when = (d: Date) =>
  `${d.toLocaleString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })} ET`;

export type HeldTradeNotice = { subject: string; intro: string; problem: string; cutoff: string };

export function heldTradeNotice(input: { partnerNames: string[]; problem: string; expiresAt: Date | null; deadline: Date | null }): HeldTradeNotice {
  const { expiresAt, deadline } = input;
  const deadlineFirst = deadline && (!expiresAt || deadline < expiresAt);
  const cutoff = deadlineFirst
    ? `Update your moves before the trade deadline, ${when(deadline)}, or the trade won't happen.`
    : expiresAt
      ? `Update your moves by ${when(expiresAt)}, or the trade expires.`
      : 'Update your moves to complete the trade.';
  return {
    subject: 'FFBL trade on hold: your roster needs a change',
    intro: `Every team has approved your trade with ${input.partnerNames.join(' and ')}, but it can't go through yet.`,
    problem: input.problem,
    cutoff,
  };
}
