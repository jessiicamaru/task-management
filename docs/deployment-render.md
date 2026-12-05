# Deploying to Render

The live deployment:

| Service | URL |
| --- | --- |
| Web client (static site) | https://task-management-web-j4mh.onrender.com |
| API (web service, Docker image from GHCR) | https://task-management-api-0k2n.onrender.com |
| PostgreSQL 16 | private to Render, no public access |

This guide goes from an empty Render account to that deployment, then to deploys from CI. Every
command below was run against it, and the output shown is what came back. Region: Singapore. Plan:
free for all three.

## Prerequisites

- A Render account with GitHub connected (Render → Account settings → Connections), so that Render
  can read `render.yaml` from the repository.
- The repository on GitHub, with `main` green. The API is not built on Render: Render pulls the
  image CI published to GHCR (`ghcr.io/jessiicamaru/task-management`). The package is public, so
  Render needs no registry credentials. Check that the image exists before you start:

  ```sh
  docker manifest inspect ghcr.io/jessiicamaru/task-management:latest > /dev/null && echo ok
  ```

- `gh` (GitHub CLI) authenticated as an admin of the repository, for the CI/CD step.

## 1. Apply the blueprint

`render.yaml` declares everything: the database, the API and the static site. Applying it is the
recommended path. The manual path at the end of this section is the fallback.

1. Render → **New** → **Blueprint** → select the repository, branch `main`. Leave the path empty
   (it defaults to `render.yaml`).
2. Render lists what it will create and asks for the one value the file leaves to you,
   `CORS_ORIGINS`. Enter the static site's URL, `https://task-management-web.onrender.com` at this
   point. Render may add a suffix to that name; you fix the value in step 3.
3. **Deploy Blueprint.** Render creates the database first, then the API that references it. On
   the next sync it also creates the static site.

Two facts about this screen are worth knowing before you click:

- **The region cannot be changed later.** The database and the services must share it, or every
  query crosses the internet.
- **"All future updates to your Blueprint file will be synced automatically."** A merged change to
  `render.yaml` is applied without asking. That is how the static site was created here: it was
  added to `render.yaml` in a later pull request, and the sync created it when that PR merged.

**Internal or external connection string.** The blueprint wires `DATABASE_URL` from the database's
**internal** connection string (`fromDatabase` → `connectionString`). Its host is a single-label
name such as `dpg-…-a`, which resolves only inside Render's private network. Traffic to it never
leaves Render, and it does not count against the external connection limit. The external string,
shown on the database's *Info* page, is for `psql` from your machine. The database's
`ipAllowList: []` blocks that external path until you allow an IP.

**Manual fallback,** if the blueprint fails:

1. New → PostgreSQL: version 16, region Singapore, plan free.
2. New → Web Service → *Deploy an existing image* → `ghcr.io/jessiicamaru/task-management:latest`,
   same region. Then set:
   - health check path `/healthz`;
   - **Auto-Deploy: No**;
   - the variables in step 2.
3. New → Static Site, from this repository, with the settings of `task-management-web` in
   `render.yaml`:
   - root directory `web`;
   - build command `npm ci && npm run build`;
   - publish directory `dist`;
   - `VITE_API_URL` and `NODE_VERSION`;
   - the `/*` → `/index.html` rewrite under *Redirects/Rewrites*;
   - the headers under *Headers*.

## 2. Environment variables

Every variable in `server/.env.example`, as set on the API service:

| Variable | Value on Render | Set by |
| --- | --- | --- |
| `NODE_ENV` | `production` | blueprint |
| `PORT` | `10000` | Render injects it; the server listens on whatever it receives |
| `DATABASE_URL` | the database's internal connection string | blueprint (`fromDatabase`) |
| `DATABASE_SSL` | `true` | blueprint |
| `DB_POOL_MAX` | `5` | blueprint |
| `DB_SLOW_QUERY_MS` | default `200` | not set |
| `SEED_FORCE` | not set; never seed production | not set |
| `JWT_SECRET` | 48+ random characters | blueprint (`generateValue`): Render generates and keeps it |
| `JWT_ACCESS_TTL` | `15m` | blueprint |
| `JWT_REFRESH_TTL` | `7d` | blueprint |
| `LOG_LEVEL` | `info` | blueprint |
| `CORS_ORIGINS` | `https://task-management-web-j4mh.onrender.com` | **you** (`sync: false`) |
| `TRUST_PROXY` | Cloudflare's ranges, Render's egress block, `loopback`, `uniquelocal` | blueprint (see below) |
| `RATE_LIMIT_WINDOW_MS` | default `60000` | not set |
| `RATE_LIMIT_MAX` | default `100` | not set |
| `SHUTDOWN_TIMEOUT_MS` | default `10000` | not set |
| `API_DOCS_ENABLED` | default `true`: Swagger UI at `/api/v1/docs` | not set |
| `GIT_SHA` | baked into the image at build time | CI (`build-args`) |
| `NODE_OPTIONS` | `--max-old-space-size=460` | blueprint (not an app variable; see below) |

On the static site there are two variables:

- `VITE_API_URL` = `https://task-management-web-j4mh.onrender.com`, the site's **own** URL: the
  site proxies `/api/*` to the API (#152, section 4). It is inlined into the bundle at **build**
  time, so changing it needs a rebuild, not a restart.
- `NODE_VERSION` = `22`.

## 3. First deploy, and what a healthy log looks like

API → *Logs* during the first deploy. These are the lines from this deployment, trimmed. Yours
should show the same sequence: the entrypoint waits for the database, the migrations run, then the
server starts.

```
INSERT INTO "public"."pgmigrations" (name, run_on) VALUES ('202611280001_refresh_tokens_family_index', NOW());
Migrations complete!
{"level":"info","component":"entrypoint","msg":"migrations are up to date"}
{"level":"info","component":"entrypoint","msg":"starting: node dist/server.js"}
{"level":30,"attempt":1,"msg":"PostgreSQL connection established"}
{"level":30,"port":10000,"env":"production","logLevel":"info","database":{"host":"dpg-…-a","port":5432,"database":"taskdb_…"},"msg":"API listening"}
==> Your service is live 🎉
==> Available at your primary URL https://task-management-api-0k2n.onrender.com
```

The static site's build log ends with the bundle sizes and `==> Your site is live 🎉`.

## 4. The API behind the site, CORS, and Render's name suffix

The browser never talks to the API's host. The static site rewrites `/api/*` to the API, so the UI
and the API share one origin and the refresh token can be a first-party `SameSite=Strict` cookie
([ADR 0008](adr/0008-refresh-token-httponly-cookie.md), #152). Two `onrender.com` hosts are two
sites, and a cookie between them would be third-party, which Safari blocks.

Render appends a random suffix (`-0k2n`, `-j4mh`) when a service name is already taken on
`onrender.com`. Both names in this project were taken. Read the real URLs from the top of each
service's page, then make three values agree:

- Static site: `VITE_API_URL` in `render.yaml` = the **site's** URL. The CSP's `connect-src` is
  `'self'`.
- Static site: the first route in `render.yaml`, `/api/*` → `https://<api>/api/*`, names the API.
- API → *Environment* → `CORS_ORIGINS` = the static site's exact origin: `https://` included, no
  trailing slash. Requests through the rewrite still carry the site's `Origin`, and login, refresh
  and logout refuse any origin not listed (`403 origin_not_allowed`). Then **Save, rebuild, and
  deploy**, or *Manual Deploy* afterwards. With auto-deploy off, *Save only* stores the value but
  the running process keeps the old one.

The post-deploy smoke test checks all three (`scripts/deploy/smoke-deployed.sh web`). By hand:

```sh
curl -s https://task-management-web-j4mh.onrender.com/api/v1/_probe/client-address
```
```
{"ip":"<your public address>"}
```

The same address as from the API's own URL means the rewrite works and `TRUST_PROXY` finds the
caller on both paths. The preflight must echo the site's origin:

```sh
curl -s -o /dev/null -D - -X OPTIONS https://task-management-api-0k2n.onrender.com/api/v1/auth/login \
  -H "Origin: https://task-management-web-j4mh.onrender.com" -H "Access-Control-Request-Method: POST" \
  | grep -i access-control-allow-origin
```
```
access-control-allow-origin: https://task-management-web-j4mh.onrender.com
```

## 5. Verify

```sh
curl -s https://task-management-api-0k2n.onrender.com/healthz
```
```
{"status":"ok","uptime":2281,"version":"0.1.0+26b20d0"}
```

`version` names the commit the image was built from.

```sh
curl -s https://task-management-api-0k2n.onrender.com/readyz
```
```
{"status":"ready","checks":{"database":"ok","latencyMs":37}}
```

`database: ok` means the pool reached PostgreSQL over SSL and the migrations ran.

Then open the web client, register, sign in, create a project and a task. The post-deploy smoke test
and browser journey below do the same on every deploy.

Check the static site's routing and headers:

```sh
curl -sI https://task-management-web-j4mh.onrender.com/projects/abc | grep -iE "^HTTP|content-security|x-frame"
curl -sI https://task-management-web-j4mh.onrender.com/index.html | grep -i cache-control
```
```
HTTP/1.1 200 OK
content-security-policy: default-src 'self'; script-src 'self'; … connect-src 'self'; …
x-frame-options: DENY
Cache-Control: no-cache
```

A deep link returns 200 with `index.html`: that is the rewrite working.

## Production settings (#47)

The application is configured for a laptop by default. On Render it runs behind a TLS-terminating
proxy, against a managed PostgreSQL with a low connection ceiling, on an instance with 512 MB of
memory. Each setting below has a wrong value that fails in a way that is hard to attribute.

| Setting | Value on Render | Why, and what the wrong value does |
| --- | --- | --- |
| `TRUST_PROXY` | a list in `render.yaml`: `loopback`, `uniquelocal`, Cloudflare's published ranges, Render's egress `74.220.48.0/24` | `req.ip` is the caller, so each client gets its own rate-limit bucket and each session records the right address. Measured on this deployment, a direct request reaches the app as `client, <Cloudflare>, <Render LB 10.x>` and one through the static site's `/api` rewrite as `client, <Cloudflare>, <Cloudflare>, <Render egress>, <Cloudflare>, <Render LB 10.x>`. The default, one hop, took the load balancer for the caller: a handful of buckets for the whole internet. `true` trusts the leftmost `X-Forwarded-For`, which the caller writes. A list trusts only those networks, so a forged prefix is ignored (`tests/unit/trust-proxy.test.ts`, with the measured chains). If Cloudflare publishes new ranges or Render's egress moves, update the list: until then the limiter keys on the unknown hop. |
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

**Verified on the deployed service:** `/readyz` reports `database: ok` with SSL, and the first
request after a sleep succeeds within the smoke test's 3-minute wait. `req.ip`, below.

## Deploy on green (#45)

Render's auto-deploy is off for both services (`autoDeploy: false` in `render.yaml`), because it
deploys on every push, including one whose CI failed. Deploys come from the `ci` workflow instead,
after every gate passed on the same commit:

- **`deploy api`** deploys the image `publish` just pushed (`ghcr.io/…:sha-<short>`, never
  `latest`) through the Render API, then polls until the deploy is `live`. It fails on
  `build_failed`, `update_failed` or a 15-minute timeout. After that, `scripts/deploy/smoke-deployed.sh`
  checks against the real URL:
  - `/healthz` reports **the merged commit**, which proves the new build is the one serving;
  - `/readyz` reports `database: ok`;
  - the API sees the caller's public address, not a proxy's (`TRUST_PROXY`, #47);
  - a login with the smoke-test account succeeds, its body has no `refreshToken`, and it sets
    `tm_refresh` with `HttpOnly`, `Secure`, `SameSite=Strict` and `Path=/api/v1/auth` (#152).
- **`deploy web`** builds the static site on Render from the same commit, after the API when both
  changed. It then checks:
  - a deep link serves `index.html`, so the SPA rewrite works;
  - the bundle calls the site's own URL (`WEB_URL`), and the CSP's `connect-src` is `'self'`;
  - `WEB_URL/api/*` reaches the API, which sees the same caller as on its own URL;
  - the API's CORS allows the site's origin, which login, refresh and logout also require.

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
deploys it through the same script, and runs **that commit's own** smoke test against it. Main's
script checks what main's code does, which an older image may never have done.

Mind the web client. The workflow rolls back the API only. If the rollback crosses a change to
the API's contract, the deployed UI still expects the newer API. Before #164 the API returned the
refresh token in the body and set no cookie, so with the current UI sign-in works but a reload
signs the user out. Roll the static site back too (its *Deploys* → *Rollback*), or roll forward
quickly. Render's own
button (the service → *Deploys* → previous deploy → *Rollback*) does the same without the checks.
Afterwards `main` is ahead of production and the next merge deploys it again, so revert or fix the
bad commit on `main` first. The migration stays applied: rolling back
the code does not roll back the schema. That only works because migrations **expand before they
contract** (`server/README.md`): the previous code must still run against the new schema. Do not run
`migrate:down` against production to "undo" a deploy — it drops columns the rollback may still need
and destroys their data.

## Troubleshooting

### Failures observed on this deployment

| Symptom | Cause | Fix |
| --- | --- | --- |
| The login page says "Could not reach the server". The API is healthy in `curl`. | `CORS_ORIGINS` names `task-management-web.onrender.com`, but Render created the site as `-j4mh`. The browser blocks the response, and the client reports it as a network failure. | Set `CORS_ORIGINS` to the real origin and restart the API (section 4). The preflight `curl` above shows which origin is allowed. |
| `CORS_ORIGINS` was changed but nothing changed. `/healthz` `uptime` keeps growing. | The value was saved with *Save only*. With auto-deploy off, the running process never restarts. | *Save, rebuild, and deploy*, or *Manual Deploy*. A small `uptime` confirms the restart. |
| The `deploy api` and `deploy web` jobs are always skipped, although everything is configured. | The service IDs and URLs were added as **environment** variables of `production`. A job's `if:` is evaluated before the job enters its environment, so only repository variables are visible there. | Move them to *Settings → Secrets and variables → Actions → Variables* (repository variables). |
| `deploy api` deploys (`live`), then fails with `login returned HTTP 401`. | The smoke-test account did not exist yet. It had been "registered" while CORS still blocked the site, so the registration never reached the API. | Register the account on the live site, sign in once to be sure, then re-run the job. |
| The web smoke test says the bundle does not contain the API URL, although the site works. | The API client is in a lazily loaded chunk (`App-*.js`), not in `index-*.js`. | Fixed in `scripts/deploy/smoke-deployed.sh`, which now searches every chunk the entry script names. |
| Rate-limit headers from two different networks count down the **same** bucket, and one client's requests spread over several. | `trust proxy` was one hop. Render puts Cloudflare and its own load balancer in front, so one hop is the load balancer (`10.x`), not the caller. | `TRUST_PROXY` lists the networks in front of the API (above). Found by echoing `X-Forwarded-For` from the deployed API (#162). |
| Every pull request is red in `audit` and `docker` with no code change. | New advisories were published: `cross-spawn` in npm, and busybox and openssl in the Alpine base. | Update the dependency; the runtime stage runs `apk upgrade`. Or accept the advisory in `.github/audit-allowlist.json` / `.trivyignore` with a reason and an expiry. |

### Failures the code refuses or the tests reproduce

| Symptom | Cause | Where it is guarded |
| --- | --- | --- |
| The API refuses to boot, with `CORS_ORIGINS: required in production` | The blueprint was applied without the value | `server/src/config/env.ts` (boot check) |
| The API refuses to boot, with `DATABASE_SSL: must be true …` | The external connection string is used without SSL | `server/src/config/env.ts`; `tests/unit/config.env.test.ts` |
| `too many connections`, or requests hang | `DB_POOL_MAX` is above the free plan's ~22 connections | `tests/db/api/pool-burst.test.ts` |
| One user's burst rate-limits everyone | `trust proxy` is wrong behind Render's proxy | `tests/db/api/global-rate-limit.test.ts` |
| The container exits at once with `exec format error` | CRLF line endings in `docker/entrypoint.sh` | `.gitattributes` forces LF; the image smoke test in CI starts the container |
| A deploy fails, and the previous version keeps serving | A migration failed in the entrypoint | Read the deploy log: the entrypoint prints the migration error before exiting |
| The first request after a quiet period takes 30–60 s | The free instance sleeps after 15 minutes | Expected. The client shows a "waking up" message, and the post-deploy checks wait up to 3 minutes. |

## Free-tier reality

- **The API sleeps** after 15 minutes without traffic. The static site does not sleep: it is
  served from Render's CDN.
- **The free PostgreSQL expires 90 days after creation.** Render keeps it 14 more days, then
  deletes it. Put a reminder in your calendar for day 80: upgrade it, or `pg_dump` it and create a
  new one. It has no automatic backups.
- **The disk is ephemeral.** Nothing written to the filesystem survives a deploy or a restart. The
  app writes nothing.
- **About 22 database connections** in total, hence `DB_POOL_MAX=5`.
- **Upgrading** (a paid instance) removes the sleep and gives the database backups and a longer
  life. It changes no code and no configuration in this repository other than `plan:` in
  `render.yaml`.
