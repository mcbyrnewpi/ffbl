// Commissioner mode (PLAN 5c): a per-browser switch. Off, a commissioner sees what a manager of
// their own team sees, so they don't act for another team by mistake. It only changes what pages
// show: the server still allows commissioner actions. Kept in a cookie so server-rendered pages
// can read it too (server/commish-mode.ts).

export const COMMISH_MODE_COOKIE = 'ffbl-commish-mode';
const ONE_YEAR = 60 * 60 * 24 * 365;

export const commishModeFrom = (value: string | undefined) => value === 'on';
export const commishModeCookie = (on: boolean) => `${COMMISH_MODE_COOKIE}=${on ? 'on' : 'off'}; path=/; max-age=${ONE_YEAR}; samesite=lax`;
