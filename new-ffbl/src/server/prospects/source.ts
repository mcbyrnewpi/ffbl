// Where the Top-100 sync may fetch from (PLAN S5). The route fetches the URL the commissioner
// types, so without a check it could be pointed at any address, internal ones included.
const HOSTS = new Set(['www.mlb.com', 'mlb.com']);

/** Why this URL can't be used, or null when it can. */
export function prospectSourceRefusal(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return 'Missing source URL.';
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return 'That is not a valid URL.';
  }
  if (url.protocol !== 'https:' || !HOSTS.has(url.hostname)) return 'The source must be an https://www.mlb.com page.';
  return null;
}
