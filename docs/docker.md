# Docker

## The API image

`server/Dockerfile` builds from the **repository root** (the entrypoint lives in `docker/`):

```bash
docker build -f server/Dockerfile -t task-management --build-arg GIT_SHA=$(git rev-parse --short HEAD) .
```

| Stage | Purpose |
| --- | --- |
| `deps` | `npm ci --omit=dev` — production dependencies only |
| `build` | full `npm ci`, then `tsc` to `dist/` |
| `dev` | full dependencies for the compose stack, sources bind-mounted |
| `node` | the official Node image, only so `runtime` can copy its binary |
| `runtime` | plain Alpine + the `node` binary + `node_modules` from `deps` + `dist/` + `migrations/`, as user `node`, under `tini` |

- **Non-root**: the runtime runs as `node` (uid 1000).
- **`tini` as PID 1** forwards SIGTERM to Node and reaps zombies; `docker stop` drains in-flight
  requests (#9) and exits 0 in well under the 10 s SIGKILL window.
- **Layer order**: `package*.json` and `npm ci` come before the source, so a source-only change
  rebuilds in seconds without reinstalling.
- **`GIT_SHA`** build argument → `/healthz` reports `version: 0.1.0+<sha>`.
- **`HEALTHCHECK`** polls `/healthz` for `docker run` and compose; Render uses its own check.
- **Base images** pinned to a patch version and digest; Dependabot (#44) bumps them. The runtime is
  plain Alpine (the release the Node image is built on) with only the `node` binary copied in: npm,
  corepack and yarn (~25 MB) are never used at runtime, and removing them in a later layer would not
  shrink the image. That keeps it under the 200 MB budget (#37): about 184 MB of layers. Bump
  `NODE_IMAGE` and `ALPINE_IMAGE` together.
- **CI** (#42) builds this image on every pull request and runs `scripts/ci/smoke-test-image.sh`
  against a fresh PostgreSQL: non-root, size, `/healthz` with the commit, `/readyz`, migrations,
  register + login, and exit 0 on `docker stop`. The script runs locally too; see its header.
- Lint and tests are **not** run in the image build; CI (#41) runs them on every pull request.
- The native `@node-rs/argon2` module ships a prebuilt musl binary, so Alpine works; it is
  checked by hashing and verifying a password inside the built image.

## Published images (GHCR)

Every push to `main` that passes `ci / test` and `ci / docker` publishes the runtime image (#43):

| Tag | When | Use it for |
| --- | --- | --- |
| `ghcr.io/jessiicamaru/task-management:sha-<7 chars>` | every publish | deploys and rollbacks; it never moves |
| `:latest` | main | a human pulling "the current one"; never for a deploy (a rollback to `latest` is not a rollback) |
| `:v1.2.3` | a `v1.2.3` git tag | releases |

The image carries OCI labels: `source` links the package page to the repository, and `revision` names
the commit. After pushing, the job pulls the image back from the registry and runs the same smoke test
as pull requests, so the published bytes are known to start.

- **Deploys run this image.** Render deploys a published `sha-` tag rather than building the
  Dockerfile itself, so CI and production run identical bytes and a rollback means pointing at an
  earlier tag. #45 and #46 follow this.
- **Visibility.** The repository is public. If the package page shows the package as private after
  its first publish, make it public (package settings → Change visibility). Otherwise Render needs
  registry credentials: a token with `read:packages`, entered as Render's registry credential.
- **Retention.** The `prune images` job keeps the 30 most recent versions and deletes untagged ones.
  A `v` release older than the 30 most recent images is pruned too; re-tag it if it must stay.
- **Data is not rolled back with the image.** Migrations only move forward. Keep each migration
  compatible with the previous image (expand, then contract in a later deploy), so a rollback never
  meets a schema it cannot read.

## What reaches the image

The build context is filtered by `server/Dockerfile.dockerignore`, an **allowlist**: everything is
excluded, then only `server/package*.json`, the tsconfigs, `server/src/`, `server/migrations/` and
`docker/entrypoint.sh` are let back in. A file nobody listed — a `.env`, a dump, a key — cannot be
copied by accident. The root `.dockerignore` is a denylist fallback for other root-context builds.

Verify rather than trust:

```bash
docker run --rm --entrypoint sh task-management -c 'ls -A /app; test ! -e /app/.env && echo "no .env: ok"'
docker history --no-trunc task-management | grep -i -E 'secret|password|token' || echo clean
```

### A layer is never removed by a later `RUN rm`

Each instruction adds a layer; deleting a file in a later layer only hides it. A secret copied in
one layer and removed in the next is still in the image and can be extracted with `docker save`.
The only fix is not to copy it — which is what the allowlist is for. Build-time secrets go through
`RUN --mount=type=secret`, never `COPY` or `ARG`.

## Entrypoint: migrations on start

`docker/entrypoint.sh` runs under `tini` before the server, on every start (and so on every Render
deploy):

1. **Wait for PostgreSQL** — up to `DB_WAIT_ATTEMPTS` (default 30) tries with backoff capped at 5 s;
   a database that never answers fails the start instead of hanging it.
2. **`node-pg-migrate up --advisory-lock-mode wait`** — on failure, exit 1 without starting the
   server: Render marks the deploy failed and the previous instance keeps serving.
3. **`exec "$@"`** — the server replaces the shell, so SIGTERM reaches it and the drain (#9) runs.

`RUN_MIGRATIONS=false` skips steps 1–2, for a container pointed at a database someone else
migrates. `DATABASE_SSL=true` sets `PGSSLMODE=no-verify` for the migration, matching the app.

**Two instances starting together.** node-pg-migrate's advisory-lock mode defaults to `fail`: the
second instance exits with "Another migration is already running", which would fail the deploy.
The entrypoint uses `wait`, so the second instance blocks on the lock and then finds nothing to
apply. Verified by starting two containers at once against an empty database: one applied the three
migrations, the other logged "No migrations to run!", both served, and `pgmigrations` held three
rows.

## Local stack (docker compose)

`docker-compose.yml` at the repository root runs PostgreSQL, the API and Adminer. Defaults work
without any configuration; copy `.env.example` to `.env` to change them.

| Service | URL | Notes |
| --- | --- | --- |
| `api` | http://localhost:3000 (`/api/v1/docs` for the reference) | dev target, `tsx watch`, sources bind-mounted |
| `db` | `localhost:5433`, user `postgres`, database `task_management` | PostgreSQL 16, named volume `pgdata` |
| `web` | http://localhost:5173 | Vite dev server, `web/src` bind-mounted, HMR |
| `adminer` | http://localhost:8080 | server `db`, user `postgres`, password from `POSTGRES_PASSWORD` |

```bash
docker compose up -d                       # everything (first run builds the images)
docker compose up -d db api                # backend only — the UI is not started
docker compose logs -f api                 # follow the API log
docker compose exec api npm run migrate:up # migrations (also applied on every start)
docker compose exec api npm run seed       # demo data; users alice/bob/carol@example.com, Password123!
docker compose exec db psql -U postgres -d task_management
docker compose down                        # stop; the database is kept
docker compose down -v                     # stop AND DELETE the database volume
```

- **Port 5433, not 5432.** A PostgreSQL installed on the host would otherwise shadow the
  container's, and migrations and seeds would silently land in the wrong database.
- **Migrations on start.** The api service uses the same entrypoint as production, so every `up`
  applies pending migrations — what you want after pulling. `RUN_MIGRATIONS=false` in `.env` skips it.
- **Hot reload on Windows / WSL / macOS.** File events from bind mounts often do not reach the
  container, so `tsx watch` never restarts. Set `CHOKIDAR_USEPOLLING=true` in `.env` (polling costs
  CPU, so it is off by default).
- **`node_modules`** is an anonymous volume: the container keeps its own Linux install instead of
  the host's.
- **No separate test database.** Integration tests (#33) isolate themselves with their own schema,
  so they can share this database.
- **PostgreSQL 16** to match the major version provisioned on Render (#46); change both together.

### The web service

- **`VITE_API_URL=http://localhost:3000`, not `http://api:3000`.** The API is called by the
  *browser* on the host, not by the web container, so the service name — which looks right in a
  compose file — does not resolve. The API's `CORS_ORIGINS` lists `http://localhost:5173`; with
  credentialed CORS it must be that exact origin, never `*`.
- **`--host 0.0.0.0`.** Vite binds to localhost inside the container by default: the port is
  published and nothing answers, with no error.
- **Hot reload** needs `CHOKIDAR_USEPOLLING=true` on Windows / WSL / macOS, as for the API.
- The UI waits for the API to be healthy; the API never waits for the UI.
- `web/Dockerfile` has a `dev` target (this service) and a `build` target that type-checks the app
  and bundles `dist/` for CI artefacts. Production is a Render Static Site (#66) and needs no image.
- Running Vite on the host instead (`cd web && npm run dev`) is faster on Windows and macOS and
  works against the containerised API unchanged.
