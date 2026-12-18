// Runs once before the DB test project: rebuilds the test database's schema from
// schema.prisma, so it can never drift. `migrate diff --from-empty` is read-only and
// prints the full schema SQL; we drop and recreate `public` and apply it ourselves,
// which avoids `db push --force-reset` (and its consent prompt) on every run.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import type { TestProject } from 'vitest/node';
import { assertTestDatabaseUrl } from './db-guard';

const appRoot = fileURLToPath(new URL('../../../', import.meta.url));

export default async function setup(project: TestProject) {
  // Global setup runs in Vitest's main process, which doesn't get the project's `env`.
  const url = assertTestDatabaseUrl(project.config.env?.TEST_DATABASE_URL ?? process.env.TEST_DATABASE_URL);

  const schemaSql = execFileSync(
    'npx',
    ['prisma', 'migrate', 'diff', '--from-empty', '--to-schema', 'prisma/schema.prisma', '--script'],
    { cwd: appRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
  );

  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    await client.query('DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;');
    await client.query(schemaSql);
  } finally {
    await client.end();
  }
}
