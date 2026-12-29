// Commissioner mode (PLAN 5c): a per-browser switch. Off, a commissioner sees what a manager of
// their own team sees, so they don't act for another team by mistake. It only changes what pages
// show: the server still allows commissioner actions. Kept in a cookie so server-rendered pages
// can read it too (server/commish-mode.ts).

export const COMMISH_MODE_COOKIE = 'ffbl-commish-mode';
const ONE_YEAR = 60 * 60 * 24 * 365;

export const commishModeFrom = (value: string | undefined) => value === 'on';
export const commishModeCookie = (on: boolean) => `${COMMISH_MODE_COOKIE}=${on ? 'on' : 'off'}; path=/; max-age=${ONE_YEAR}; samesite=lax`;

/**
 * Which team a free-agent add goes to (5c.1). In Commish Mode the commissioner picks any team,
 * starting from their own (or the first, without one); everyone else adds to their own team.
 */
export function addTeamId(input: { actsAsCommish: boolean; chosen: string | null; myTeamId: string | null; teams: { id: string }[] }): string | null {
  if (!input.actsAsCommish) return input.myTeamId;
  // Until the team list arrives (right after the switch is turned on), any id is taken as known.
  const known = (id: string | null) => (id && (input.teams.length === 0 || input.teams.some((t) => t.id === id)) ? id : null);
  return known(input.chosen) ?? known(input.myTeamId) ?? input.teams[0]?.id ?? null;
}
