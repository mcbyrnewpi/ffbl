import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parse } from 'dotenv';
import { defineConfig } from 'vitest/config';

// The DB tests use their own database, never DATABASE_URL. Read TEST_DATABASE_URL from
// the shell or .env.local without loading the rest of .env.local into the process.
function testDatabaseUrl(): string {
  if (process.env.TEST_DATABASE_URL) return process.env.TEST_DATABASE_URL;
  const envLocal = fileURLToPath(new URL('./.env.local', import.meta.url));
  return (existsSync(envLocal) && parse(readFileSync(envLocal)).TEST_DATABASE_URL) || '';
}

const dbUrl = testDatabaseUrl();

export default defineConfig({
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  test: {
    environment: 'node',
    projects: [
      {
        extends: true,
        test: {
          name: 'unit',
          include: ['src/**/*.test.ts'],
          exclude: ['src/**/*.db.test.ts'],
        },
      },
      {
        extends: true,
        test: {
          name: 'db',
          include: ['src/**/*.db.test.ts'],
          // One shared database: files run one at a time; db-setup empties tables per test.
          fileParallelism: false,
          // A fake email key: server code builds its client on import, and tests must never send.
          env: { TEST_DATABASE_URL: dbUrl, DATABASE_URL: dbUrl, RESEND_API_KEY: 're_test' },
          globalSetup: ['src/server/test/global-setup.ts'],
          setupFiles: ['src/server/test/db-setup.ts'],
        },
      },
    ],
  },
});
