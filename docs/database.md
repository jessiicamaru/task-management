# Database workflow

The API uses PostgreSQL 16 through one shared, bounded connection pool. Copy
`server/.env.example` to `server/.env`, create the database named by `DATABASE_URL`, then run:

```bash
cd server
npm run migrate:up
npm run migrate:status
npm run seed
```

The demo password is `Password123!` for `alice@example.com`, `bob@example.com`, and
`carol@example.com`. Alice owns two projects, Bob belongs to one, and Carol is the authorization
test outsider. Generate a planner-sized dataset with `npm run seed -- --tasks 50000`.

Create migrations with `npm run migrate:create -- descriptive-name`. Migrations are timestamped,
ordered, SQL-in-JavaScript files with a working `down`. `node-pg-migrate` takes a PostgreSQL advisory
lock, so simultaneous app boots cannot apply a migration twice — but its default lock mode is
`fail`, which makes the second boot exit with "Another migration is already running". The container
entrypoint therefore runs `--advisory-lock-mode wait`: the second instance waits, then finds nothing
to apply (verified with two containers, see `docs/docker.md`). A bad migration intentionally blocks
the boot.

**Migrations are append-only once merged.** `node-pg-migrate` records only a migration's name, so
editing, renaming or deleting one that has run leaves every database it ran on disagreeing with the
code, silently. A fix is a new migration. A new migration's timestamp must also be later than every
one on `main`. CI enforces both on pull requests (`scripts/ci/check-migrations.sh`).

The one exception is a migration that never applied in production. A migration that fails there
rolls back in its transaction and is never recorded, and the deploy fails (#45). A fix written as
a new migration would never run, because the broken one runs first. Such a migration is deleted,
and its name goes into `scripts/ci/withdrawn-migrations.txt` with the evidence that production
never applied it. That list is the only override, and it is reviewed like code. A local database
that did apply it (one migrated while its tables were empty) runs its `down` before pulling the
deletion.

**Every `down` must work.** CI runs `npm run migrate:roundtrip` against an empty database: it
applies the migrations one at a time, reverts them one at a time, and checks that each `down`
returns the schema to exactly what it was before that migration, then applies them all again. It
goes step by step because a forgotten `DROP INDEX` would otherwise be hidden by an older `down`
dropping the whole table. Run it locally against a scratch database (it refuses one that has
tables):

```bash
DATABASE_URL=postgres://postgres:postgres@localhost:5433/scratch npm run migrate:roundtrip
```

`down` is for development and for this check. To undo a deploy, roll back the image, not the schema
(`docs/deployment-render.md`).

Use expand/deploy/backfill/contract for schema changes: add compatible columns first, deploy code
that handles both shapes, backfill, and remove old columns only in a later release. Render can run
old and new instances together during a rollout.

Repository functions that accept a transaction client must use that client for every query in the
operation. Functions without one use the shared pool. Mixing them makes part of an operation commit
outside its transaction. All SQL values use `$1`, `$2`, ... parameters; never interpolate values.

Expired refresh-token records older than the 30-day forensic window can be removed with
`npm run db:cleanup`.
