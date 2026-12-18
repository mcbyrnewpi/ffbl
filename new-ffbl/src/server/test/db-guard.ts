// DB-backed tests drop the schema and empty every table, so they must never reach a
// real database. Every entry point checks the URL here first.

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

export function assertTestDatabaseUrl(url: string | undefined): string {
  if (!url) {
    throw new Error(
      'TEST_DATABASE_URL is not set. Add it to new-ffbl/.env.local (see RUNBOOK, "Running tests").',
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error('TEST_DATABASE_URL is not a valid URL.');
  }

  const database = decodeURIComponent(parsed.pathname.replace(/^\//, ''));
  if (!LOCAL_HOSTS.has(parsed.hostname)) {
    throw new Error(`Refusing to run DB tests against host "${parsed.hostname}": only localhost is allowed.`);
  }
  if (!database.endsWith('_test')) {
    throw new Error(`Refusing to run DB tests against database "${database}": its name must end in _test.`);
  }
  return url;
}
