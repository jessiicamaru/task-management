import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';

import { runner } from 'node-pg-migrate';
import pg from 'pg';
import { afterAll, inject } from 'vitest';

import { withSearchPath } from './guard.js';

/*
 * Runs before each database test file, in that file's own module context. It gives the file a
 * private schema with the migrations applied and points the app's DATABASE_URL at it — before the
 * test imports the app, so the app's config and pool see the schema from their first query.
 *
 * Schema per file, not a rolled-back transaction per test: the code under test opens its own
 * transactions (withTransaction), which a wrapping transaction would break. Separate schemas also
 * make parallel test files safe against one server.
 *
 * Migrations run straight into each schema (noLock: different schemas cannot collide). With three
 * migrations this takes well under a second per file — cheaper than cloning a template schema,
 * which PostgreSQL cannot do natively.
 */

const baseUrl = inject('testDatabaseUrl');
const schema = `test_${randomBytes(6).toString('hex')}`;

await runner({
  databaseUrl: baseUrl,
  dir: fileURLToPath(new URL('../../migrations', import.meta.url)),
  direction: 'up',
  schema: [schema, 'public'],
  createSchema: true,
  migrationsSchema: schema,
  migrationsTable: 'pgmigrations',
  noLock: true,
  checkOrder: true,
  log: () => {},
});

process.env.DATABASE_URL = withSearchPath(baseUrl, schema);
process.env.TEST_SCHEMA = schema;

afterAll(async () => {
  // Close the app's pool first, or DROP SCHEMA waits on its idle connections.
  const { closePool } = await import('../../src/db/pool.js');
  await closePool().catch(() => undefined);

  const client = new pg.Client({ connectionString: baseUrl });
  await client.connect();
  try {
    await client.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
  } finally {
    await client.end();
  }
});
