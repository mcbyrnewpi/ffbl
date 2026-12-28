// The words of the notices a team gets about its roster (step 5b.3): the email, and the note on
// its own team page. Pure.

export type Notice = { heading: string; subject: string; problem: string; action: string };

/** The over-cap email's words: a warning before the compliance date, or a reminder after it. */
export function overCapNotice(input: { teamName: string; count: number; cap: number; afterCompliance: boolean }): Notice {
  const { teamName, count, cap, afterCompliance } = input;
  const over = count - cap;
  const players = over === 1 ? 'player' : 'players';
  return {
    heading: 'Roster over the cap',
    subject: `${teamName} is over the ${cap}-player roster cap`,
    problem: `${teamName} has ${count} players, ${over} over the offseason cap of ${cap}.`,
    action: afterCompliance
      ? `The compliance date has passed. Drop or trade ${over} ${players} to get to ${cap} or fewer.`
      : `Drop or trade ${over} ${players} before the compliance date.`,
  };
}

/** A team over a level or list limit while limits are enforced (server/roster/limits.ts checkLimits). */
export function overLimitNotice(input: { teamName: string; problems: string[] }): Notice {
  return {
    heading: 'Roster over a limit',
    subject: `${input.teamName} is over a roster limit`,
    problem: `${input.teamName}: ${input.problems.join(' ')}`,
    action: OVER_LIMIT_ACTION,
  };
}

export const OVER_LIMIT_ACTION =
  'Move players out of the full levels or lists, or drop them. Until then nothing can move into them, and a trade must leave the roster within its limits.';
