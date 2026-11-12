# Contributing

This page lists every rule a tool in this repository enforces, so that nothing rejects a
contribution without its reason being written down somewhere. Setup is in the
[README quickstart](README.md#quickstart); the project's principles are in
[`.specify/memory/constitution.md`](.specify/memory/constitution.md).

## The path of a change

1. **An issue first** for anything bigger than a typo: a bug report or feature request form, or a
   planned item titled like a commit (`feat(tasks): …`).
2. **A branch**, never `main` (see [Branches](#branches)).
3. **Commits** in Conventional Commits form; the `commit-msg` hook checks each one.
4. **`npm run verify`** from the repository root before pushing: the same gates as CI.
5. **A pull request** using the template, with `Closes #N`.
6. **Merge** once `ci / ci-ok` is green and the branch is up to date with `main`.

## Branches

`main` is protected by a ruleset: changes arrive only through a pull request, `ci / ci-ok` must
pass, the branch must be up to date with `main`, and force pushes and deletion are refused. A
direct push is rejected by GitHub, admins included.

| Kind of work | Branch name | Example |
| --- | --- | --- |
| An issue | `<type>/<issue-number>-<slug>` | `fix/12-task-status-filter` |
| A feature with a spec (`/dev-new-session`) | `NNN-<slug>` | `024-api-integration-tests` |

The PR tooling reads the issue number and the type from the name. The two forms coexist on
purpose: one for tickets, one for Spec Kit features.

## Commits

Conventional Commits, checked by commitlint in the `commit-msg` hook (installed by `npm ci` in
`server/`). The full rules, the scope list and when `--no-verify` is acceptable are in
[`docs/commits.md`](docs/commits.md). In short:

```
<type>(<scope>): <subject in lower case, no period, at most 72 characters>
```

- **Types:** `feat` `fix` `refactor` `perf` `test` `docs` `build` `ci` `chore` `style` `revert`
- **Scopes** (an unknown scope is an error): `api` `auth` `users` `projects` `tasks` `db` `config`
  `health` `web` `ui` `docker` `ci` `deploy` `docs` `test` `tooling` `repo` `obs` `e2e`
  `quality` `setup` `specs`

Real examples from this history:

```
fix(api): page through rows that share a timestamp or have no due date
feat(deploy): production hardening - SSL rule, proxy and pool tests, settings
ci: run every down migration, and keep shipped migrations append-only
```

The `pre-commit` hook runs `lint-staged`: `eslint --fix` and `prettier --write` on the staged files
of `server/`, and of `web/` when its dependencies are installed.

## Checks

Run them locally with `npm run verify` (add `-- --no-test` for the fast ones). `npm run fix` applies
the automatic fixes. CI runs the jobs below on every pull request; `ci / ci-ok` is the one required
check. It passes when every job passed or was skipped because its application did not change.

| Job | Fails when |
| --- | --- |
| `server`, `web` | lint, typecheck or Prettier finds a problem; a test fails; coverage drops below a threshold (`server/vitest.config.js`, `web/vite.config.ts`) |
| `server` | a migration does not apply; a shipped migration was edited, renamed or deleted, or a new one is not the newest; a `down` does not restore the schema from before it ([`docs/database.md`](docs/database.md)) |
| `web` | the build fails, or the bundle exceeds 280 KB gzip (`scripts/ci/bundle-size.mjs`) |
| `docker` | the image does not build, runs as root, exceeds 200 MB, or fails the smoke test (health, readiness, migrations, register and login, a clean stop); or Trivy finds a fixable HIGH/CRITICAL vulnerability |
| `e2e` | the Playwright journey or viewer story fails, or axe finds a serious or critical accessibility violation |
| `structure` | a file, folder or function passes its limit, or a recorded excess grows ([README](README.md#working-on-this-repo)) |
| `audit` | a high or critical npm advisory is not accepted in `.github/audit-allowlist.json` |
| `secrets` | gitleaks finds a secret in the new commits (`.gitleaks.toml`) |

CodeQL also runs on pull requests and reports to the Security tab; read its findings before merging.

**When a gate blocks a change that is right**, change the gate in the same PR and say why: lower a
coverage threshold, raise a structure limit, accept an advisory with a reason and an expiry. Do not
add a test that asserts nothing to buy a number back.

## Rules that tests enforce

Some conventions live in tests, so they fail as an ordinary test with a pointed message:

- **Every environment variable the server reads is in `server/.env.example`**
  (`tests/unit/config.env.test.ts`). A new variable must also go, in the same PR, into
  `docker-compose.yml` if the local stack needs it, and into `render.yaml`, either as a value or as
  `sync: false` to be set in the Render dashboard. `render.yaml` may only set variables the app
  reads (`tests/unit/render-blueprint.test.ts`). A variable that exists in code but not on Render is
  a deploy that boots and then dies, the most common production break in this kind of project.
- **`server/openapi.json` matches the code.** After changing a request or response schema, run
  `npm run openapi:generate` in `server/` and commit the result (`tests/integration/openapi.test.ts`).
- **Every project-, task- and comment-scoped endpoint has a row in the authorization matrix**
  (`tests/db/api/authorization-matrix.test.ts`), deciding what each role gets. Non-members get 404,
  never 403 ([ADR 0005](docs/adr/0005-not-found-for-non-members.md)).

## Migrations

Migrations are **append-only** once merged, and **expand before they contract**: the previous image
must still run against the new schema, because rolling back a deploy does not roll back the schema.
Add a column first, deploy code that handles both shapes, and drop the old column in a later
release. Details in [`docs/database.md`](docs/database.md) and
[ADR 0004](docs/adr/0004-migrations-in-entrypoint.md).

## Labels

Every issue and PR carries labels from one taxonomy. The issue and PR skills apply them; a
maintainer corrects them. No check fails on a missing label, but filtering the backlog depends on
them.

| Label | Meaning | Who applies it |
| --- | --- | --- |
| `type: feat` `fix` `refactor` `docs` `chore` `test` `ci` | the Conventional Commit type | issue form, or the skill, from the title |
| `area: api` `auth` `projects` `tasks` `db` `obs` `web` `ui` `docker` `ci` `deploy` `test` `e2e` `docs` | what the change touches; a frontend change carries `web` plus its domain | the skill, from the paths |
| `risk: security` `breaking` `migration` | only when true | the skill or the reviewer |
| `size: XS` … `XL` | computed from the diff, on PRs only | `/gh-pr-create` |

## Dependencies

Dependabot opens one grouped PR a month per ecosystem. Majors of npm packages and base images are
not proposed: they are upgraded on purpose, with the changelog read. Nothing merges automatically.
See [`SECURITY.md`](SECURITY.md) for the security policy and how a finding is accepted.

## Decisions

A choice that is not obvious and would be easy to undo by accident gets an ADR in
[`docs/adr/`](docs/adr/README.md): one page, context, decision, consequences. Read the relevant one
before changing password hashing, tokens, pagination, migrations, authorization responses or
database TLS.

## Tidying up

`npm run cleanup` lists local branches and worktrees whose PRs have merged, and `-- --apply`
removes them.
