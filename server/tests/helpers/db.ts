import { query } from '../../src/db/pool.js';

/**
 * Makes the next matching write fail inside PostgreSQL, to prove a multi-statement operation is
 * atomic: if the first statement survives the failure of a later one, there was no transaction.
 *
 * `when` is a plpgsql condition over NEW; the trigger lives in this test file's own schema and is
 * removed when `run` settles.
 */
export async function withFailingWrite<T>(
  table: string,
  event: 'INSERT' | 'UPDATE',
  when: string,
  run: () => Promise<T>,
): Promise<T> {
  const name = `fail_${table}_${event.toLowerCase()}`;
  await query(`
    CREATE OR REPLACE FUNCTION ${name}() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF ${when} THEN RAISE EXCEPTION 'forced failure (test)'; END IF;
      RETURN NEW;
    END $$`);
  await query(
    `CREATE TRIGGER ${name} BEFORE ${event} ON ${table} FOR EACH ROW EXECUTE FUNCTION ${name}()`,
  );
  try {
    return await run();
  } finally {
    await query(`DROP TRIGGER ${name} ON ${table}`);
    await query(`DROP FUNCTION ${name}()`);
  }
}

export async function count(sql: string, params: unknown[] = []): Promise<number> {
  const { rows } = await query<{ n: number }>(`SELECT (${sql})::int AS n`, params);
  return rows[0]!.n;
}
