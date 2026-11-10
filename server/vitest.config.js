import { defineConfig } from 'vitest/config';

// Test-only values; nothing here reaches a real database or signs a real token.
const env = {
  NODE_ENV: 'test',
  // Unit tests never touch a database: port 1 is closed, so an accidental query fails loudly
  // instead of reaching whatever happens to be running. The db project overrides this per file.
  DATABASE_URL: 'postgres://postgres:postgres@127.0.0.1:1/unit_tests_have_no_database',
  JWT_SECRET: 'test-only-secret-that-is-at-least-32-characters',
  LOG_LEVEL: 'silent',
};

export default defineConfig({
  test: {
    // Several suites spawn the server through tsx (boot, crash, SIGTERM); cold-starting tsx while
    // other suites run in parallel can exceed Vitest's 5 s default.
    testTimeout: 20_000,
    globals: false,
    projects: [
      {
        // No database: unit tests and HTTP tests against injected fakes. Fast, run anywhere.
        extends: true,
        test: {
          name: 'unit',
          include: ['tests/unit/**/*.test.ts', 'tests/integration/**/*.test.ts'],
          env,
        },
      },
      {
        // A real PostgreSQL (docker compose up -d db). Each file gets its own migrated schema, so
        // files run in parallel safely (tests/db/setup.ts).
        extends: true,
        test: {
          name: 'db',
          include: ['tests/db/**/*.test.ts'],
          globalSetup: ['tests/db/global-setup.ts'],
          setupFiles: ['tests/db/setup.ts'],
          // A suite makes far more requests per minute than a client; the limiters are tested on
          // their own (#24), not tripped by accident here.
          env: { ...env, RATE_LIMIT_MAX: '100000' },
        },
      },
    ],
  },
});
