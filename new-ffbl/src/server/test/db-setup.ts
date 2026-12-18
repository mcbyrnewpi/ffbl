// Runs in each DB test file before it loads. The config points DATABASE_URL at the
// test database; check it again here, before anything imports the Prisma client.
import { afterAll, beforeEach } from 'vitest';
import { assertTestDatabaseUrl } from './db-guard';

assertTestDatabaseUrl(process.env.DATABASE_URL);

const { prisma } = await import('@/lib/prisma');

let tables: string[] | undefined;

// Every test starts from empty tables.
beforeEach(async () => {
  tables ??= (
    await prisma.$queryRaw<{ tablename: string }[]>`SELECT tablename FROM pg_tables WHERE schemaname = 'public'`
  ).map((t) => `"public"."${t.tablename}"`);
  if (tables.length > 0) {
    await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${tables.join(', ')} RESTART IDENTITY CASCADE`);
  }
});

afterAll(async () => {
  await prisma.$disconnect();
});
