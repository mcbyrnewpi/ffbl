// Birthdays are calendar dates, stored as midnight UTC. Formatting one with the browser's clock
// (new Date(x).toLocaleDateString()) showed the day before anywhere west of UTC, the whole US
// included (found in the step 5 staging run). Read the date part instead.

/** "6/21/2001" from "2001-06-21", an ISO timestamp or a Date; null when there's nothing usable. */
export function formatBirthdate(value: string | Date | null | undefined): string | null {
  if (!value) return null;
  const iso = value instanceof Date ? (Number.isNaN(value.getTime()) ? '' : value.toISOString()) : value;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return null;
  return `${Number(m[2])}/${Number(m[3])}/${m[1]}`;
}
