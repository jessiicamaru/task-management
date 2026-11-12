# 0004. Migrations run from the container entrypoint

- **Status:** accepted
- **Date:** 2026-11-10
- **Deciders:** jessiicamaru

## Context

A schema change has to be applied before the code that needs it serves a request ([#40](https://github.com/jessiicamaru/task-management/issues/40)). The usual
options:

- **A separate release step**, such as a Render pre-deploy command or a one-off job, which runs
  once per deploy. It is the cleanest, but the free instance type this project deploys to does not
  offer one.
- **A manual `npm run migrate:up`** before each deploy, which is forgotten exactly once, in
  production.
- **The container applies them on start**, before the server listens.

## Decision

`docker/entrypoint.sh` waits for PostgreSQL (bounded retries), runs `node-pg-migrate up` with
`--advisory-lock-mode wait`, and only then `exec`s the server. If a migration fails, the container
exits non-zero. `RUN_MIGRATIONS=false` skips the step for a container pointed at a database someone
else migrates.

## Consequences

- A deploy cannot start new code on an old schema: if the migration fails, the deploy fails and
  Render keeps the previous instance serving.
- Two instances starting together do not race. The advisory lock makes the second wait, then find
  nothing to apply; with the default lock mode it would exit and fail the deploy.
- **Rolling back the image does not roll back the schema.** The previous image runs against the new
  schema, so migrations must be backward compatible: expand, deploy, then contract in a later
  release (`docs/database.md`). This is the rule a reviewer has to check.
- Shipped migrations are append-only, and every `down` is exercised by CI (#122). Neither is used
  to undo a deploy against production: that would drop columns the rollback still needs.
- A long migration delays startup, and Render's health check waits for it. A data backfill that
  takes minutes belongs in a separate script, not in a migration.
- `exec` in the entrypoint is what lets SIGTERM reach Node, so `docker stop` drains gracefully (the
  image smoke test checks exit code 0). Wrapping the entrypoint in another shell breaks it.
- Revisit if the service moves to a plan or platform with a release phase.
