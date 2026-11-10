/**
 * Where the database suite may run. A test run truncates and drops schemas; pointed at the
 * development database it destroys data, pointed at Render's it is an incident. Only localhost is
 * allowed unless ALLOW_REMOTE_TEST_DB=1.
 */
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]', 'db', 'postgres']);

export const DEFAULT_TEST_DATABASE_URL =
  'postgres://postgres:postgres@localhost:5433/task_management_test';

export function assertSafeTestDatabase(url: string, allowRemote: boolean): void {
  let host: string;
  try {
    host = new URL(url).hostname;
  } catch {
    throw new Error('TEST_DATABASE_URL is not a valid URL');
  }
  if (!LOCAL_HOSTS.has(host) && !allowRemote) {
    throw new Error(
      `Refusing to run the database suite against "${host}": only localhost is allowed. ` +
        'Set ALLOW_REMOTE_TEST_DB=1 if this really is a disposable test database.',
    );
  }
}

/** The same URL with every connection's search_path set to the given schema (then public). */
export function withSearchPath(url: string, schema: string): string {
  const parsed = new URL(url);
  parsed.searchParams.set('options', `-c search_path=${schema},public`);
  return parsed.toString();
}
