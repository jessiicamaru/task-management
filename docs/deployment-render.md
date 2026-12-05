# Deploying to Render

> The full guide — database, web service, environment, first deploy, CI wiring — is
> [#48](https://github.com/jessiicamaru/task-management/issues/48). This page starts with the part
> the entrypoint (#40) makes necessary.

## Production settings (#47)

The application is configured for a laptop by default. On Render it runs behind a TLS-terminating
proxy, against a managed PostgreSQL with a low connection ceiling, on an instance with 512 MB of
memory. Each setting below has a wrong value that fails in a way that is hard to attribute.

| Setting | Value on Render | Why, and what the wrong value does |
| --- | --- | --- |
| `trust proxy` | `1`, in code (`src/app.ts`) | `req.ip` is the caller, so each client gets its own rate-limit bucket. `false` keys every request on Render's proxy: one shared bucket, and one user's burst locks everyone out. `true` trusts the leftmost `X-Forwarded-For`, which the caller writes, so anyone escapes the limit by inventing an address. Both are covered by `tests/db/api/global-rate-limit.test.ts`. |
| `DATABASE_URL` | the database's **internal** URL | The internal hostname (`dpg-…-a`) only resolves inside Render's private network. |
| `DATABASE_SSL` | `true` with the external URL | **Refused at boot** in production when `DATABASE_URL` points at a public (dotted) host and SSL is off: password hashes and tokens would cross the internet in clear. Private hosts (`localhost`, `db`, Render's internal name) may run without it. With SSL on, the pool uses `rejectUnauthorized: false`: Render's certificate does not chain to a root the container trusts, and that is Render's documented setting. The stricter alternative is to download Render's CA and pass it as `ca:` in `src/db/pool.ts`; not done yet, and recorded here so the choice is visible. |
| `DB_POOL_MAX` | `5` | Render's free PostgreSQL allows about 22 connections in total, shared by every instance, the migrations and any `psql` session. The default `10` is for a laptop. A burst larger than the pool queues and succeeds (`tests/db/api/pool-burst.test.ts`); a pool larger than the database's ceiling fails with `too many connections`, or hangs. |
| `NODE_OPTIONS` | `--max-old-space-size=460` (to measure) | On a 512 MB instance V8 should collect garbage before the container is OOM-killed: an OOM kill leaves no log line at all. 460 is the starting point from #47, not a measured value; check memory under load on the deployed service before relying on it. Too low and the process spends its time in GC. |
| `LOG_LEVEL` | `info` | Render's free tier keeps little log history. Health probes (`/healthz`, `/readyz`) already log at `debug`, so they do not crowd out useful lines. |
| `CORS_ORIGINS` | the web app's URL | Required in production, and `*` is refused everywhere (credentialed CORS). |
| `JWT_SECRET` | a generated 48+ character value | Refused at boot when shorter than 32 characters or equal to the `.env.example` placeholder. |

Built into the server and needing no configuration: `keepAliveTimeout` 65 s and `headersTimeout`
66 s (`src/start.ts`), above the 60 s idle timeout of common load balancers. If Node closed an idle
connection first, a request the proxy sent at that moment would come back as a 502.

**Cold start.** A free instance sleeps after about 15 minutes without traffic, and the next request
waits 30 to 60 seconds while it starts. This is the platform, not a bug. The post-deploy smoke test
(#45) has to wait long enough to survive it. A keep-warm pinger works against the free tier and is
not used.

**Still to verify on the deployed service** (needs #45/#46): `req.ip` is the real caller, two
clients get separate rate-limit buckets, `/readyz` reports `database: ok` with SSL, and the first
request after 20 minutes idle succeeds.

## Deploy on green (#45)

Render's auto-deploy is off for both services (`autoDeploy: false` in `render.yaml`), because it
deploys on every push, including one whose CI failed. Deploys come from the `ci` workflow instead,
after every gate passed on the same commit:

- **`deploy api`** deploys the image `publish` just pushed (`ghcr.io/…:sha-<short>`, never
  `latest`) through the Render API, then polls until the deploy is `live`. It fails on
  `build_failed`, `update_failed` or a 15-minute timeout. After that, `scripts/deploy/smoke-deployed.sh`
  checks three things against the real URL:
  - `/healthz` reports **the merged commit**, which proves the new build is the one serving;
  - `/readyz` reports `database: ok`;
  - a login with the smoke-test account succeeds.
- **`deploy web`** builds the static site on Render from the same commit, after the API when both
  changed. It then checks four things:
  - a deep link serves `index.html`, so the rewrite works;
  - the bundle contains `API_URL`;
  - the CSP allows `API_URL`;
  - the API's CORS allows the site's origin.

Both jobs are skipped until the deploy is configured. To turn them on, once:

1. Render: *Account settings → API Keys → Create API key*.
2. Register the smoke-test account through the deployed API or UI. Use a dedicated email and a
   strong password, and use it for nothing else.
3. GitHub: *Settings → Environments → production* (the first deploy creates it). Add these
   **environment secrets**:
   - `RENDER_API_KEY`
   - `SMOKE_TEST_EMAIL`
   - `SMOKE_TEST_PASSWORD`
4. GitHub: *Settings → Secrets and variables → Actions → Variables*. Add these **repository
   variables**:
   - `RENDER_API_SERVICE_ID` and `RENDER_WEB_SERVICE_ID`: the `srv-…` id on each service's
     *Settings* page;
   - `API_URL` and `WEB_URL`: each service's `https://…onrender.com` URL.

   These are variables rather than secrets because job conditions can read variables and cannot
   read secrets.

## Post-deploy browser journey (#67)

After the deploy jobs, `ci` calls `.github/workflows/deployed-e2e.yml`, which also runs on demand
and daily at 01:17 UTC. It drives the **deployed** site against the **deployed** API in Chromium
(`web/e2e/deployed.spec.ts`): register, sign in, create a project and a task, move the task to
in progress, comment, hard-reload the task's deep link, sign out. It fails with a named cause in
each of these cases:

- the API's `CORS_ORIGINS` does not list the site's origin, which surfaces as console errors;
- the SPA rewrite is missing, so the reload 404s;
- the session does not survive the reload, which goes through `POST /auth/refresh` cross-origin;
- `/healthz` names a commit other than the one just deployed.

Run it by hand from `web/`:

```sh
E2E_BASE_URL=https://task-management-web-j4mh.onrender.com E2E_API_URL=https://task-management-api-0k2n.onrender.com/api/v1 npx playwright test -c playwright.deployed.config.ts
```

**Decisions.**
- **It runs against production.** A staging pair would double the free-plan footprint. Each run
  makes a unique `deployed-…@e2e.test` user and deletes its project at the end, even when a step
  failed; the project's tasks, comments and memberships go with it.
- **It does not roll back on its own.** A failure fails the run and uploads the trace (with the
  browser console), the screenshot and the video. A human decides, and rolls back with the rollback
  workflow if the deploy is at fault. Revisit this once the suite has a record of passing.

**Sweep of test users.** The API has no endpoint to delete a user, so the accounts stay; each is
one row plus revoked refresh tokens. Remove them now and then from the database's shell
(Render → the database → *Shell*, or `psql` with the external URL from an allowed IP). Projects
must go first, because `projects.owner_id` does not cascade:

```sql
BEGIN;
DELETE FROM projects WHERE owner_id IN (SELECT id FROM users WHERE email LIKE '%@e2e.test');
DELETE FROM users WHERE email LIKE '%@e2e.test';
COMMIT;
```

## Rollback when a migration succeeded and the new code is broken

Migrations run in the container entrypoint before the server starts (`docs/docker.md`). If they
fail, the deploy fails and the previous instance keeps serving — nothing to do.

If they **succeed** and the new code then misbehaves, redeploy the previous image. Use *Actions →
rollback → Run workflow* with its tag (e.g. `sha-4fe71be`): it checks the tag still exists in GHCR,
deploys it through the same script and runs the same smoke test against that commit. Render's own
button (the service → *Deploys* → previous deploy → *Rollback*) does the same without the checks.
Afterwards `main` is ahead of production and the next merge deploys it again, so revert or fix the
bad commit on `main` first. The migration stays applied: rolling back
the code does not roll back the schema. That only works because migrations **expand before they
contract** (`server/README.md`): the previous code must still run against the new schema. Do not run
`migrate:down` against production to "undo" a deploy — it drops columns the rollback may still need
and destroys their data.
