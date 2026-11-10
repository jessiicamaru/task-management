import { existsSync, readFileSync } from 'node:fs';

import pg from 'pg';
import type { TestProject } from 'vitest/node';

import { assertSafeTestDatabase, DEFAULT_TEST_DATABASE_URL } from './guard.js';

declare module 'vitest' {
  export interface ProvidedContext {
    testDatabaseUrl: string;
  }
}

/** TEST_DATABASE_URL from the environment, else server/.env.test, else the compose default. */
function resolveUrl(): { url: string; allowRemote: boolean } {
  const file = new URL('../../.env.test', import.meta.url);
  const fromFile: Record<string, string> = {};
  if (existsSync(file)) {
    for (const line of readFileSync(file, 'utf8').split('\n')) {
      const match = /^([A-Z_]+)=(.*)$/.exec(line.trim());
      if (match?.[1]) fromFile[match[1]] = match[2] ?? '';
    }
  }
  const url =
    process.env.TEST_DATABASE_URL ?? fromFile.TEST_DATABASE_URL ?? DEFAULT_TEST_DATABASE_URL;
  const allowRemote = (process.env.ALLOW_REMOTE_TEST_DB ?? fromFile.ALLOW_REMOTE_TEST_DB) === '1';
  return { url, allowRemote };
}

/**
 * Runs once per test run, before any database test file: refuses a non-local database, checks the
 * server is reachable (one clear message instead of forty connection errors), creates the test
 * database if needed, and installs the extensions once in `public` — so a test file dropping its
 * own schema can never take an extension the other files are using with it.
 */
export default async function setup(project: TestProject): Promise<void> {
  const { url, allowRemote } = resolveUrl();
  assertSafeTestDatabase(url, allowRemote);

  const target = new URL(url);
  const database = target.pathname.slice(1);
  const maintenance = new URL(url);
  maintenance.pathname = '/postgres';

  const admin = new pg.Client({
    connectionString: maintenance.toString(),
    connectionTimeoutMillis: 5000,
  });
  try {
    await admin.connect();
  } catch (err) {
    // A refused connection is an AggregateError with an empty message; its code says it all.
    const { code, message } = (err ?? {}) as { code?: string; message?: string };
    const reason = code ?? (message || String(err));
    throw new Error(
      `Cannot reach the test PostgreSQL at ${target.host} (${reason}). ` +
        'Is it running? Locally: `docker compose up -d db`.',
    );
  }
  try {
    const exists = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [database]);
    if (exists.rowCount === 0) {
      // Identifiers cannot be parameters; the name comes from our own config, not from input.
      await admin.query(`CREATE DATABASE "${database.replace(/"/g, '""')}"`);
    }
  } finally {
    await admin.end();
  }

  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    await client.query('CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA public');
    await client.query('CREATE EXTENSION IF NOT EXISTS citext WITH SCHEMA public');
    // Leftovers from an interrupted run (a crashed worker never reaches afterAll).
    const stale = await client.query<{ nspname: string }>(
      "SELECT nspname FROM pg_namespace WHERE nspname LIKE 'test\\_%'",
    );
    for (const { nspname } of stale.rows) {
      await client.query(`DROP SCHEMA IF EXISTS "${nspname}" CASCADE`);
    }
  } finally {
    await client.end();
  }

  project.provide('testDatabaseUrl', url);
}
