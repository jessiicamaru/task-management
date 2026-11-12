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

## Rollback when a migration succeeded and the new code is broken

Migrations run in the container entrypoint before the server starts (`docs/docker.md`). If they
fail, the deploy fails and the previous instance keeps serving — nothing to do.

If they **succeed** and the new code then misbehaves, redeploy the previous image (Render →
the service → *Deploys* → previous deploy → *Rollback*). The migration stays applied: rolling back
the code does not roll back the schema. That only works because migrations **expand before they
contract** (`server/README.md`): the previous code must still run against the new schema. Do not run
`migrate:down` against production to "undo" a deploy — it drops columns the rollback may still need
and destroys their data.
