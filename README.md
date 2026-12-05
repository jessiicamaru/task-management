# Task Management

A full-stack task manager: teams create **projects**, invite **members** with roles, and move
**tasks** through a status workflow with priorities, due dates, assignees and comments. A **React**
client and a **Node.js + PostgreSQL** API, containerized with **Docker**, gated and published by
**GitHub Actions**, and configured for **Render**.

[![ci](https://github.com/jessiicamaru/task-management/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/jessiicamaru/task-management/actions/workflows/ci.yml)
[![codeql](https://github.com/jessiicamaru/task-management/actions/workflows/codeql.yml/badge.svg?branch=main)](https://github.com/jessiicamaru/task-management/actions/workflows/codeql.yml)
[![license: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**Live:** [task-management-web-j4mh.onrender.com](https://task-management-web-j4mh.onrender.com)
(register an account to try it) · API [`/healthz`](https://task-management-api-0k2n.onrender.com/healthz)
· [Swagger UI](https://task-management-api-0k2n.onrender.com/api/v1/docs/)

> **Cold start:** the API runs on Render's free plan and sleeps after 15 minutes without traffic.
> The first request after that takes 30–60 seconds while it wakes. The client shows a "waking up"
> message meanwhile. A slow first load is the platform, not a broken deployment.

## Features

- **Accounts:** registration and login with argon2id password hashing, short-lived JWT access
  tokens, and opaque refresh tokens that rotate on every use and revoke their whole family when a
  stolen one is replayed.
- **Projects:** role-based membership (`owner`, `admin`, `member`, `viewer`), ownership transfer,
  and a 404 rather than a 403 for anyone outside a project.
- **Tasks:** a board and a list, with filters (status, priority, assignee, due dates, search),
  sorting, keyset pagination that stays correct while rows change, enforced status transitions,
  assignment and comments.
- **API reference:** OpenAPI 3.1, served with Swagger UI at `/api/v1/docs`.
- **Delivery:** a non-root image under 200 MB, smoke-tested on every pull request; unit,
  integration, component and Playwright tests with coverage gates; dependency, image and secret
  scanning; a tested image published to GHCR on every merge.

## Screenshots

The task board, with filters and the four status columns:

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/board-dark.png">
  <img alt="The task board of a seeded project" src="docs/images/board-light.png">
</picture>

A task opens in a drawer, at its own URL, for editing, assignment and comments:

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/task-drawer-dark.png">
  <img alt="The task drawer over the board" src="docs/images/task-drawer-light.png">
</picture>

Both themes follow the system setting and can be switched in the header. GitHub shows the pictures
in the theme you are reading in; all six are in [docs/images/](docs/images/), regenerated with
`npm run screenshots` in `web/`.

## Quickstart

Docker is the only requirement.

```bash
cp .env.example .env
docker compose up --build              # PostgreSQL, the API and the web app; about 2 minutes
docker compose exec api npm run seed   # demo users, projects and tasks
```

The API applies its own migrations when it starts, so there is no separate migrate step. Then:

```bash
curl localhost:3000/readyz
# {"status":"ready","checks":{"database":"ok","latencyMs":3}}
```

| | |
| --- | --- |
| Web app | <http://localhost:5173> |
| API reference | <http://localhost:3000/api/v1/docs> |
| Database UI (Adminer) | <http://localhost:8080> (server `db`, user and password `postgres`) |
| Demo accounts | `alice@example.com`, `bob@example.com`, `carol@example.com`, password `Password123!` |

Alice owns two projects, Bob belongs to one, and Carol belongs to none: sign in as each to see how
the screens change by role. On Windows or macOS, add `CHOKIDAR_USEPOLLING=true` to `.env` if edits
do not reload ([docs/docker.md](docs/docker.md)).

### Without Docker

Node 22.12 or later and a PostgreSQL 16 instance:

```bash
cd server
cp .env.example .env        # point DATABASE_URL at your database
npm ci
npm run migrate:up
npm run seed
npm run dev                 # http://localhost:3000

cd ../web                   # in another shell
cp .env.example .env        # VITE_API_URL=http://localhost:3000
npm ci
npm run dev                 # http://localhost:5173
```

## API

Every endpoint, from the OpenAPI document. Requests under `/api/v1` other than `auth` need
`Authorization: Bearer <accessToken>`. `cookie` means the HttpOnly refresh-token cookie that login
sets (#152): the refresh token never appears in a response body. The full reference, with request and response schemas, is
[`server/openapi.json`](server/openapi.json), served at `/api/v1/docs`.
`server/tests/unit/readme-endpoints.test.ts` fails when this table and the API disagree.

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| GET | `/healthz` | – | Liveness |
| GET | `/readyz` | – | Readiness: the database answers |
| POST | `/api/v1/auth/register` | – | Register |
| POST | `/api/v1/auth/login` | – | Log in: access token, and the refresh token as a cookie |
| POST | `/api/v1/auth/refresh` | cookie | Rotate the refresh token |
| POST | `/api/v1/auth/logout` | cookie | Revoke the refresh token and clear the cookie |
| GET | `/api/v1/auth/me` | bearer | The current user |
| GET | `/api/v1/projects` | bearer | My projects, paged |
| POST | `/api/v1/projects` | bearer | Create a project |
| GET | `/api/v1/projects/{id}` | bearer | A project, with task counts |
| PATCH | `/api/v1/projects/{id}` | bearer | Rename or describe it (owner, admin) |
| DELETE | `/api/v1/projects/{id}` | bearer | Delete it (owner) |
| GET | `/api/v1/projects/{id}/members` | bearer | Members and roles |
| POST | `/api/v1/projects/{id}/members` | bearer | Add a member by email (owner, admin) |
| DELETE | `/api/v1/projects/{id}/members/me` | bearer | Leave the project |
| PATCH | `/api/v1/projects/{id}/members/{userId}` | bearer | Change a member's role (owner, admin) |
| DELETE | `/api/v1/projects/{id}/members/{userId}` | bearer | Remove a member (owner, admin) |
| POST | `/api/v1/projects/{id}/transfer-ownership` | bearer | Hand the project to another member (owner) |
| GET | `/api/v1/projects/{id}/tasks` | bearer | Tasks: filters, sort, cursor |
| POST | `/api/v1/projects/{id}/tasks` | bearer | Create a task (not viewers) |
| GET | `/api/v1/tasks/{id}` | bearer | A task |
| PATCH | `/api/v1/tasks/{id}` | bearer | Edit a task |
| DELETE | `/api/v1/tasks/{id}` | bearer | Delete a task |
| PATCH | `/api/v1/tasks/{id}/status` | bearer | Move a task, within the allowed transitions |
| PATCH | `/api/v1/tasks/{id}/assignee` | bearer | Assign or unassign |
| GET | `/api/v1/tasks/{taskId}/comments` | bearer | Comments, paged |
| POST | `/api/v1/tasks/{taskId}/comments` | bearer | Comment (not viewers) |
| PATCH | `/api/v1/comments/{id}` | bearer | Edit your own comment |
| DELETE | `/api/v1/comments/{id}` | bearer | Delete a comment (author, owner, admin) |

Errors share one shape, `{ "error": { "code", "message", "details", "requestId" } }`; the
`requestId` matches the `x-request-id` header and the server log.

## Architecture

```mermaid
flowchart LR
    user[Browser] -->|one origin: assets, and /api/* with<br/>Bearer JWT + HttpOnly refresh cookie| static[Render Static Site<br/>React SPA]
    static -->|/api/* rewrite| proxy[Render proxy<br/>TLS termination]
    proxy --> api[Web service<br/>Node 22 + Express 5<br/>Docker image from GHCR]
    api -->|private network, TLS| db[(Managed PostgreSQL 16)]

    dev[Developer] -->|pull request| gha[GitHub Actions]
    gha -->|lint · test · e2e · scan · smoke-test the image| gha
    gha -->|on main: publish sha- image| ghcr[(GHCR)]
    ghcr -->|deploy api: Render API, exact sha- tag| api
    gha -->|deploy web: build at the same commit| static
    gha -.->|smoke test + browser journey on the live URLs| static
```

The browser only ever talks to the static site's origin: it proxies `/api/*` to the API, so the
refresh token can be a first-party `SameSite=Strict` HttpOnly cookie
([ADR 0008](docs/adr/0008-refresh-token-httponly-cookie.md)).

The API is a container image built once and promoted: CI builds it on every pull request and
starts it against a real PostgreSQL; a merge to `main` publishes it with an immutable `sha-` tag;
Render runs that image rather than building its own. Render's auto-deploy is off on purpose, so
only a commit that passed CI can be deployed.

| | Choice |
| --- | --- |
| **API** | Node.js 22, TypeScript, Express 5, `pg`, `node-pg-migrate`, zod, pino |
| **Web** | React 19, TypeScript, Vite, React Router, TanStack Query, React Hook Form, Tailwind |
| **Database** | PostgreSQL 16 |
| **Tests** | Vitest and Supertest (API), Testing Library and MSW (web), Playwright with axe (end to end) |
| **Container** | Multi-stage Alpine image, non-root, tini as PID 1, migrations in the entrypoint |
| **CI/CD** | GitHub Actions with path filters, GHCR, Render |

The decisions that are easy to undo by accident are recorded in [docs/adr/](docs/adr/README.md).

## Repository layout

```
task-management/
  server/          Express API: its own package.json, tests, Dockerfile, migrations
  web/             React client: its own package.json, component tests, Playwright e2e/
  docker/          the API container's entrypoint (compose lives at the root)
  docs/            database, Docker, deployment, commit conventions, ADRs
  scripts/         repository-wide tools: verify, structure, cleanup, CI helpers
  .github/         workflows, Dependabot, issue and PR templates
  render.yaml      the Render blueprint
  local/           gitignored scratch space
```

`web/` never imports from `server/`: it talks to the API over HTTP, the same contract any other
client gets.

## Configuration

Each application validates its environment at startup and refuses to boot with a clear message.
The variables, with their defaults and meaning, are documented in one place each:
[`server/.env.example`](server/.env.example), [`web/.env.example`](web/.env.example), and
[`.env.example`](.env.example) for the compose stack. Production values are in
[`render.yaml`](render.yaml) and explained in [docs/deployment-render.md](docs/deployment-render.md).

## Tests

```bash
npm run verify                          # everything CI checks, from the repository root
cd server && npm run test:unit          # no database
cd server && npm run test:integration   # needs `docker compose up -d db`
cd web && npm test                      # component tests
cd web && npm run test:e2e              # Playwright, against the running compose stack
```

Coverage thresholds are enforced per area (`npm run test:coverage` in either package). Details:
[server/README.md](server/README.md#tests), [web/README.md](web/README.md#tests).

## Deployment

Production runs on Render (Singapore), all of it described in [`render.yaml`](render.yaml):
- a web service running the published API image;
- a managed PostgreSQL 16;
- a static site for the web app.

Every merge to `main` that passes CI deploys itself, in order:
1. publish the image;
2. deploy the API through the Render API and wait for `live`;
3. smoke-test it (`/healthz` must name the merged commit);
4. build the static site at the same commit;
5. run a Playwright journey against the live URLs.

A rollback is a redeploy of an earlier `sha-` image ([`rollback.yml`](.github/workflows/rollback.yml)).

[docs/deployment-render.md](docs/deployment-render.md) is the guide from an empty Render account,
with the troubleshooting this deployment actually ran into.

## Roadmap

| Milestone | Ships | |
| --- | --- | --- |
| [M1 Foundations](https://github.com/jessiicamaru/task-management/milestone/1) | Both apps boot: config, logging, error contract, health checks, design tokens | done |
| [M2 Data layer and API client](https://github.com/jessiicamaru/task-management/milestone/2) | Schema, migrations, seed data, the typed web API client | done |
| [M3 Auth end-to-end](https://github.com/jessiicamaru/task-management/milestone/3) | Sign up, sign in, stay signed in | done |
| [M4 Projects end-to-end](https://github.com/jessiicamaru/task-management/milestone/4) | Projects, invitations, the role matrix enforced and rendered | done |
| [M5 Tasks end-to-end](https://github.com/jessiicamaru/task-management/milestone/5) | Board, filters, transitions, comments, the API reference | done |
| [M6 Containerization and local stack](https://github.com/jessiicamaru/task-management/milestone/6) | `docker compose up` runs the whole thing | done |
| [M7 Testing and quality gates](https://github.com/jessiicamaru/task-management/milestone/7) | Integration, component and Playwright coverage with enforced thresholds | done |
| [M8 CI pipeline](https://github.com/jessiicamaru/task-management/milestone/8) | Every PR linted, tested, built and scanned; images published | done |
| [M9 Deploy and docs](https://github.com/jessiicamaru/task-management/milestone/9) | Live on Render, deployed on green, documented end to end | in progress |

Each milestone is a vertical slice, the API and the screens for one capability shipped together,
so every one of them ended with something to click.

## Working on this repo

Read [CONTRIBUTING.md](CONTRIBUTING.md): it lists every convention a tool here enforces. Before
pushing, run the CI gates locally from the repository root:

```bash
npm run verify                  # lint, typecheck, format check, structure and tests in server/ and web/
npm run verify -- --no-test     # the static gates only: seconds, no database needed
npm run verify -- --only web    # one package
npm run fix                     # eslint --fix and prettier --write in both packages
npm run cleanup                 # dry run: local branches/worktrees whose PRs merged
npm run cleanup -- --apply      # remove them (each printed with the SHA that restores it)
```

The tests need the compose database (`docker compose up -d db`). Lint, typecheck and format run in
parallel, then each package's tests in turn; a failing gate's output is printed at the end, and the
others stay quiet. `verify` never changes a file; `fix` is the command that does.

`verify` (and CI) also runs `npm run structure`: at most 500 lines per file, 25 code files per
folder and a complexity of 20 per function. What already exceeds a limit is recorded in
`scripts/structure-baseline.json` and may not grow. When you bring something back under a limit, the
check asks you to record it with `npm run structure -- --write-baseline`, so the baseline only moves
down. When a limit blocks a change that is right, raise or exempt it in the same PR and say why.

`cleanup` asks GitHub, not git, whether a branch merged: rebase merges give every commit a new SHA,
so `git branch --merged` misses most of them. It never touches `main`, the current branch, a
worktree with uncommitted changes, a branch with commits after its PR merged, or (without
`--include-agent-worktrees`) the worktrees under `.claude/worktrees/`.

The repository ships with Claude Code skills that encode these conventions:

| Skill | What it does |
| --- | --- |
| `/gh-issues` | Browse the backlog. `--next` reports what is **ready**, what is **blocked by an open dependency**, and what is already assigned. |
| `/gh-issue-create` | File an issue with the right Conventional Commit title, `type:` / `area:` / `risk:` labels and milestone, and insists on evidence rather than a description. |
| `/gh-pr-create` | Open a PR: base branch, description from the template, linked issue, labels and badges. |
| `/gh-pr-review` | Review a PR through security, bugs, contracts, tests, quality and docs lenses. |
| `/gh-setup` | One-time GitHub access setup, plus the label taxonomy and milestones. |

Spec Kit workflows (`/speckit-specify`, `/speckit-plan`, `/speckit-tasks`, `/speckit-implement`) live
under [.specify/](.specify/) for work large enough to deserve a spec rather than a ticket.

## License

MIT, see [LICENSE](LICENSE).
