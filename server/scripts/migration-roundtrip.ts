/**
 * Migration round trip (#122): against an EMPTY database, apply the migrations one at a time,
 * recording the schema after each; revert them one at a time, checking that each `down` returns
 * the schema to exactly what it was before that migration; then apply them all again. Fails when
 * a direction errors or a schema differs.
 *
 *   DATABASE_URL=postgres://…/scratch npm run migrate:roundtrip
 *
 * Step by step, not all-down-then-up: an index a `down` forgets disappears anyway when an older
 * migration drops its table, so only reverting the newest migration on its own — what a real
 * rollback does — shows it.
 *
 * A `down` nobody has run is discovered when someone needs it, during an incident; this runs it on
 * every pull request instead. It refuses a database that already has tables, so it can never be
 * pointed at one that matters.
 */
/* eslint-disable no-console -- a CLI script whose output is its report */
import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';

import pg from 'pg';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is required');

const migrations = readdirSync(new URL('../migrations/', import.meta.url))
  .filter((name) => /\.(c|m)?js$|\.ts$|\.sql$/.test(name))
  .sort();

const step = (message: string) => console.log(`\n==> ${message}`);

function migrate(direction: 'up' | 'down', count?: number): void {
  execFileSync(
    'npx',
    ['node-pg-migrate', direction, ...(count === undefined ? [] : [String(count)])],
    { stdio: 'inherit', shell: process.platform === 'win32', env: process.env },
  );
}

/**
 * Everything a migration can create in `public`, as sorted text: columns with their types,
 * defaults and nullability; constraints with their definitions; indexes; enum types and their
 * labels; functions; triggers. Two snapshots are equal when the schemas are.
 */
async function snapshot(client: pg.Client): Promise<string[]> {
  const queries = [
    `SELECT 'column ' || table_name || '.' || column_name || ' ' || data_type || ' null=' ||
            is_nullable || ' default=' || coalesce(column_default, '') AS line
       FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name <> 'pgmigrations'`,
    `SELECT 'constraint ' || conrelid::regclass || ' ' || conname || ' ' ||
            pg_get_constraintdef(oid) AS line
       FROM pg_constraint
      WHERE connamespace = 'public'::regnamespace AND conrelid::regclass::text <> 'pgmigrations'`,
    `SELECT 'index ' || indexdef AS line FROM pg_indexes
      WHERE schemaname = 'public' AND tablename <> 'pgmigrations'`,
    `SELECT 'enum ' || t.typname || ' ' || string_agg(e.enumlabel, ',' ORDER BY e.enumsortorder) AS line
       FROM pg_type t JOIN pg_enum e ON e.enumtypid = t.oid
      WHERE t.typnamespace = 'public'::regnamespace GROUP BY t.typname`,
    `SELECT 'function ' || p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' AS line
       FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace`,
    `SELECT 'trigger ' || tgrelid::regclass || ' ' || tgname AS line FROM pg_trigger
      WHERE NOT tgisinternal AND tgrelid::regclass::text NOT LIKE 'pg_%'`,
  ];
  const lines: string[] = [];
  for (const sql of queries) {
    const { rows } = await client.query<{ line: string }>(sql);
    lines.push(...rows.map((row) => row.line));
  }
  return lines.sort();
}

async function userTables(client: pg.Client): Promise<string[]> {
  const { rows } = await client.query<{ table_name: string }>(
    `SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name <> 'pgmigrations' ORDER BY 1`,
  );
  return rows.map((r) => r.table_name);
}

const diff = (expected: string[], actual: string[]): string[] => [
  ...expected.filter((line) => !actual.includes(line)).map((line) => `  - ${line}`),
  ...actual.filter((line) => !expected.includes(line)).map((line) => `  + ${line}`),
];

const client = new pg.Client({ connectionString: url });
await client.connect();
try {
  const existing = await userTables(client);
  if (existing.length > 0) {
    throw new Error(
      `refusing to run: the database already has tables (${existing.join(', ')}). Point ` +
        'DATABASE_URL at an empty scratch database.',
    );
  }

  // after[i]: the schema once the first i migrations have run; after[0] is the empty schema.
  const after: string[][] = [await snapshot(client)];
  for (const [i, name] of migrations.entries()) {
    step(`up ${i + 1}/${migrations.length}: ${name}`);
    migrate('up', 1);
    after.push(await snapshot(client));
  }
  const full = after[migrations.length] ?? [];
  console.log(`schema: ${full.length} objects`);

  for (let i = migrations.length; i >= 1; i -= 1) {
    const name = migrations[i - 1];
    step(`down ${i}/${migrations.length}: ${name}`);
    migrate('down', 1);
    const changes = diff(after[i - 1] ?? [], await snapshot(client));
    if (changes.length > 0) {
      throw new Error(
        `down of ${name} does not restore the schema before it:\n${changes.join('\n')}`,
      );
    }
  }
  const leftTables = await userTables(client);
  if (leftTables.length > 0) throw new Error(`down left tables behind: ${leftTables.join(', ')}`);
  console.log('\nevery down restored the schema from before its migration');

  step('up again: all migrations');
  migrate('up');
  const changes = diff(full, await snapshot(client));
  if (changes.length > 0) {
    throw new Error(`the schema after down + up differs from the first up:\n${changes.join('\n')}`);
  }

  console.log(`\nMigration round trip passed: ${full.length} schema objects, identical.`);
} finally {
  await client.end();
}
