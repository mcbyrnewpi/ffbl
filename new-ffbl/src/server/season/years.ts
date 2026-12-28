// Which year a page shows when it has a year picker (step 5b.4): the one asked for in the URL if
// there's anything to show for it, otherwise the default for where the league is (state.ts:
// standingsYear for standings, draftYear for the draft). Pure.

export function chooseYear(requested: string | null | undefined, available: number[], fallback: number): number {
  const year = Number(requested);
  return Number.isInteger(year) && available.includes(year) ? year : fallback;
}

/** The years to offer in a picker, newest first: every year with data, and the default even if it has none yet. */
export const yearOptions = (available: number[], fallback: number) => [...new Set([...available, fallback])].sort((a, b) => b - a);
