# server — Task Management API

TypeScript on Node.js 22 + Express 5 + PostgreSQL 16. This directory is a self-contained application: its own
`package.json`, `Dockerfile` and test suite. Nothing outside it imports from it — the frontend talks
to it over HTTP only.

The API behind the web app: accounts with rotating refresh tokens, projects with role-based
membership, tasks with filtering, keyset pagination, status transitions and comments, and an
OpenAPI 3.1 reference at `/api/v1/docs`. Every endpoint is listed in the
[root README](../README.md#api); the decisions behind it are in [`docs/adr/`](../docs/adr/README.md).

## Getting started

Requires Node.js **22.12 or newer** (`nvm use` reads `.nvmrc`).

```bash
npm ci
cp .env.example .env   # local defaults; every key is validated at boot
npm run dev            # tsx watch, restarts on change; listens on $PORT, default 3000
curl localhost:3000/healthz   # {"status":"ok","uptime":…,"version":"0.1.0"}
npm test
npm run build && npm start   # compiled output in dist/, as production runs it
```

TypeScript runs under `strict`, `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes` (the
same flags as `web/`). Imports name the compiled file — `./app.js`, not `./app.ts` — as NodeNext
resolution requires. Why compiled rather than run directly: [ADR 0007](../docs/adr/0007-typescript-server.md).

## Configuration

Every environment variable is read once, at boot, by [`src/config/env.ts`](src/config/env.ts) and
validated as a whole. A missing or malformed one stops the process with a single report of
`KEY: reason` lines — never the value. Code reads the frozen `config` from `src/config/index.ts`
(`config.http`, `config.db`, `config.jwt`, …); `process.env` anywhere else fails lint.

`.env` is loaded only outside production. [`.env.example`](.env.example) lists every variable with
its default. In production `JWT_SECRET` must be at least 32 characters and not the example
placeholder, and `CORS_ORIGINS` is required; `*` is refused everywhere.

## Request pipeline

[`src/app.ts`](src/app.ts) builds the app with `createApp()` — a factory, so tests build one per
suite and nothing opens a connection on import. The middleware order is load-bearing and commented
in place: trust the proxies `TRUST_PROXY` names (one hop by default) → request logging → helmet → CORS → compression → body parsing (100 KB
limit) → health routes → `/api/v1` ([`src/routes/index.ts`](src/routes/index.ts)) → 404 → error
handler. CORS always sends credentials, so `CORS_ORIGINS` must list explicit origins; `*` is refused
at boot. Errors use one shape: `{ "error": { "code", "message", "details", "requestId" } }`.

## Validation

Inputs are validated at the edge with [`validate()`](src/middlewares/validate.ts) and zod:

```ts
router.post('/tasks', validate({ body: createTaskBody }), controller.create);
router.get('/tasks', validate({ query: paginationQuery }), controller.list);
```

Handlers see **parsed** values: the parsed body replaces `req.body`; the parsed query and params are
on `req.validated` (Express 5's `req.query` is a getter — assigning to it throws). Failures from every
part go to the error handler as one 422 with `details: [{ path, message, code }]`, paths prefixed
`body.`, `query.` or `params.`. Body schemas use `strictBody()`, so an unknown key is an error naming
the key rather than silently dropped. Shared schemas live in
[`src/utils/schemas.ts`](src/utils/schemas.ts) — `email` (trimmed and lowercased *before* the format
check), `uuidParam`, `paginationQuery` (`limit` 1–100, default 20), `sortQuery(fields)`, `isoDate`;
module schemas sit beside their module and are exported for the OpenAPI document (#32).

## Health probes

Mounted at the root, before authentication and rate limiting — a probe never needs a token and is
never throttled.

| Probe | Answers | Used by |
| --- | --- | --- |
| `GET /healthz` | 200 `{ status, uptime, version }` while the process runs. Never touches the database: a liveness probe that fails on a database blip gets a healthy process killed. | Render's health check |
| `GET /readyz` | 200 `{ status: 'ready', checks: { database: 'ok', latencyMs } }`, or **503** `{ status: 'not_ready', … }` when `SELECT 1` fails or exceeds 2 s | compose (`service_healthy`), the deploy smoke test |

`version` is `package.json`'s version plus `+<sha>` when the image was built with `GIT_SHA`.
`/readyz` is not cached (a cached "ready" hides an outage) and does not report migration status
(it would fail the probe mid-rollout, while the old instance must keep serving). It uses the shared
bounded pool and the same query timeout as application traffic.

## Shutdown

Every Render deploy and every `docker stop` sends SIGTERM to an instance that is still serving.
[`src/start.ts`](src/start.ts) handles SIGTERM and SIGINT once (a second signal is ignored) with
the sequence in [`src/shutdown.ts`](src/shutdown.ts): `/readyz` turns 503 → the listener closes
and idle keep-alive sockets are dropped → in-flight requests finish → the PostgreSQL pool closes
→ logs flush → exit 0. If that takes longer than `SHUTDOWN_TIMEOUT_MS` (default
10 s — keep it below the platform's SIGKILL grace period), the outstanding request count is logged
and the process exits 1. `keepAliveTimeout` is 65 s, above the usual 60 s proxy idle timeout, so the
proxy rather than Node closes idle connections.

## Errors

Every failure answers `{ "error": { "code", "message", "details", "requestId" } }`. Throw an
`AppError` subclass from [`src/utils/errors.ts`](src/utils/errors.ts) —
`throw new NotFoundError('Task not found', 'task_not_found')` — and the handler in
[`src/middlewares/error-handler.ts`](src/middlewares/error-handler.ts) does the rest. `code` is
snake_case and part of the API contract. A `ZodError` answers 422 `validation_failed` with
`{ path, message }` details; PostgreSQL unique / foreign-key violations answer 409 and bad input
syntax 400. Anything else is a bug: 500 `internal_error`, nothing from the original error in the
body, the stack in the log. 4xx log at `warn` without a stack, 5xx at `error` with one.

There is no `asyncHandler`: Express 5 forwards a rejected handler promise to the error handler
(a test pins this), and a promise nobody awaits is a lint error. An unhandled rejection or
uncaught exception outside a request logs fatally and exits 1 so the container restarts.

## Logging

[pino](https://getpino.io) via [`src/config/logger.ts`](src/config/logger.ts): JSON lines in
production (what Render's log viewer parses), pretty output in development. Every request gets an
`x-request-id` — the incoming one if it looks like an id, a UUID otherwise — echoed on the response
and on every log line the request produces, including lines logged from services through the
shared `logger` (an AsyncLocalStorage context carries it). 5xx log at `error`, 4xx at `warn`,
health probes only at `debug`. Passwords, tokens, auth headers, cookies, `DATABASE_URL` and
`JWT_SECRET` are redacted; the startup line names the database host, never the URL.

## Layout

```
server/
  src/
    server.ts          # process entrypoint: config, listener, graceful shutdown
    app.ts             # builds the Express app, exported for tests
    config/            # env validation (zod), pino logger
    db/                # pool, transaction helper, seed
    middlewares/       # authenticate, project role guard, validate, errors, rate limiting
    modules/
      auth/            # register, login, refresh rotation, logout, /auth/me
      projects/        # projects + membership + ownership transfer
      tasks/           # tasks, listing, status transitions, assignment
      comments/        # task comments
      health/          # /healthz, /readyz
      users/           # empty scaffold: the profile is served by GET /auth/me
    openapi/           # the OpenAPI document, built from the zod schemas
    utils/
  migrations/          # node-pg-migrate, append-only, every down exercised in CI
  scripts/             # openapi:generate, migrate:roundtrip
  tests/
    unit/              # no database
    integration/       # HTTP against injected fakes
    db/                # real PostgreSQL, a schema per file
  Dockerfile
  package.json
  tsconfig.json        # strict type check of src + tests; tsconfig.build.json emits dist/
```

Each module holds `*.routes.ts`, `*.controller.ts`, `*.service.ts`, `*.repository.ts` and
`*.schema.ts`. HTTP concerns, business logic and SQL stay in separate files.

## Scripts

CI, the Dockerfile and Render call these by name — rename one only together with its callers.

| Script | Purpose |
| --- | --- |
| `npm run build` | compile `src/` to `dist/` (`tsc -p tsconfig.build.json`) |
| `npm start` | production entrypoint (`node dist/server.js`) |
| `npm run dev` | watch mode (`tsx watch src/server.ts`) |
| `npm run typecheck` | `tsc --noEmit` over sources and tests — Vitest and tsx do not type-check |
| `npm run lint` / `npm run lint:fix` | ESLint 9 flat config with type-aware `typescript-eslint` (`eslint.config.js`) |
| `npm run format` / `npm run format:check` | Prettier (`.prettierrc`); CI runs the check |
| `npm test` / `npm run test:watch` | Vitest + Supertest, both projects (see Tests) |
| `npm run test:unit` / `npm run test:integration` | no-database tests / real-PostgreSQL tests |
| `npm run test:coverage` | Both projects with coverage; fails below the thresholds (see Coverage) |
| `npm run migrate:up` / `migrate:down` / `migrate:create` / `migrate:status` | Apply, reverse, create and inspect migrations (needs `DATABASE_URL`) |
| `npm run seed` | Idempotent demo users, projects, comments and 20 tasks; pass `-- --tasks 50000` for index testing |
| `npm run db:cleanup` | Delete refresh-token records expired for more than 30 days |

See [`docs/database.md`](../docs/database.md) for migration rules, demo credentials and transaction
conventions.

## Tests

Two Vitest projects:

| Project | Files | Needs | Command |
| --- | --- | --- | --- |
| `unit` | `tests/unit`, `tests/integration` | nothing (repositories are injected fakes) | `npm run test:unit` |
| `db` | `tests/db` | a PostgreSQL — `docker compose up -d db` | `npm run test:integration` |

`npm test` runs both (about 10 s locally). The `db` project:

- **Schema per test file.** `tests/db/setup.ts` creates `test_<random>`, applies the migrations into
  it and points the app's `DATABASE_URL` at it (`search_path`) before the test imports the app;
  the schema is dropped after the file. Files therefore run **in parallel** against one server
  without interfering. Not a rolled-back transaction per test: the code under test opens its own
  transactions.
- **Safety.** It refuses any database host other than localhost unless `ALLOW_REMOTE_TEST_DB=1`,
  and says *"is docker compose up?"* once if the server is unreachable. The database
  (`task_management_test` on port 5433 by default; see `.env.test.example`) is created if missing.
- **Helpers** in `tests/helpers/`: `testApp()` (the real app for Supertest, no port bound),
  `registerUser()` / `loginAs()` / `authedRequest()`, `makeProject()` / `makeTask()` /
  `addMember()`, and `expectStatus()`, which fails with the endpoint and the response body rather
  than only "expected 200, got 500".

### Coverage

`npm run test:coverage` runs both projects (the `db` suites are what reach the repositories), prints
a per-directory table and writes `coverage/` (`lcov.info`, an HTML report, `coverage-summary.json`).
`coverage/` is git-ignored and never enters the Docker image.

Thresholds live in `vitest.config.js`, set per scope rather than one flat number:

| Scope | Lines | Branches | Why |
| --- | --- | --- | --- |
| `src/modules/auth/**` | 90 | 85 | security-critical |
| `src/middlewares/**` | 90 | 85 | every request passes through |
| `src/modules/**` | 80 | 70 | |
| everything | 75 | 65 | floor |

Below a threshold the command exits non-zero and names the scope and the metric. Excluded files
(seed, one-shot CLI scripts, the process entry point) each carry their reason in the config.

**When the gate blocks a legitimate change**, lower the threshold deliberately in the same PR and
say why in its description. Do not add a test that asserts nothing to buy the number back: the gate
exists to make "this has no test" a visible decision, not to be satisfied.

## Commits

`npm ci` installs git hooks (husky): `pre-commit` lints and formats staged files, `commit-msg`
enforces Conventional Commits with a fixed scope list. See [docs/commits.md](../docs/commits.md).

## Non-negotiables

These are checked on every pull request by `/gh-pr-review`:

- **Every query uses `$1, $2` parameters.** No template literal ever interpolates a value into SQL.
- **A pool client is released on every path** — `finally { client.release() }`, or go through
  `withTransaction`. A leaked client exhausts the pool and the service stops answering with nothing
  in the log.
- **Identity comes from the verified token**, never from `req.body.userId` or a query parameter.
- **A new environment variable lands in `.env.example`, the compose file and Render in the same
  change.**
- **Migrations expand before they contract.** Render rolls a new instance in while the old one still
  serves traffic.

## API

The OpenAPI 3.1 reference is served at `/api/v1/docs` (Swagger UI — use **Authorize** with an
`accessToken` from `POST /auth/login`) and `/api/v1/openapi.json`, unless `API_DOCS_ENABLED=false`.
It is generated in [`src/openapi/document.ts`](src/openapi/document.ts) from the same zod schemas
the routes validate with; response schemas sit beside each module and a type test keeps them equal
to what the services return.

A copy is committed as [`openapi.json`](openapi.json). After changing a schema or a route:

```bash
npm run openapi:generate   # rewrite openapi.json
npm run openapi:lint       # redocly lint — must stay clean
```

Tests fail if the committed copy differs from the generated one, if a route is missing from the
spec (or the spec documents a route that does not exist), or if an error response does not use
the shared `Error` schema.
