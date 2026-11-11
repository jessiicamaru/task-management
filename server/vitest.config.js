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
    // `npm run test:coverage` (#36). Both projects run, so the db suites count too: they are what
    // reaches the repositories. The gate exists to make "no test" a visible decision, not to chase
    // a number — when it blocks a legitimate change, lower the threshold in the same PR and say why.
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: [
        // Development data; run by hand (`npm run seed`), never in production.
        'src/db/seed.ts',
        // One-shot CLI scripts (`npm run db:cleanup`, `npm run migrate:status`): top-level await
        // that runs on import, so there is nothing to call from a test.
        'src/db/cleanup.ts',
        'src/db/migration-status.ts',
        // The process entry point: listens on a port and installs process-wide handlers. Exercised
        // by the suites that spawn a real server (boot, crash, SIGTERM), which run in a child
        // process that coverage cannot see.
        'src/server.ts',
        'src/process-handlers.ts',
        // Type declarations only.
        'src/types/**',
      ],
      reporter: ['text', 'text-summary', 'lcov', 'html', 'json-summary', 'json'],
      reportsDirectory: 'coverage',
      // Differentiated rather than flat: a uniform 80% invites tests written to raise a number.
      // A file matching a scope must meet that scope; every file counts toward the global floor.
      thresholds: {
        lines: 75,
        branches: 65,
        // Security-critical: the uncovered branch in an authorization check is the dangerous one.
        'src/modules/auth/**': { lines: 90, branches: 85 },
        // Every request passes through these.
        'src/middlewares/**': { lines: 90, branches: 85 },
        'src/modules/**': { lines: 80, branches: 70 },
      },
    },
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
