# web — Task Management UI

React 19 + Vite + TypeScript single-page app. Talks to [`server/`](../server) over REST; it has no
backend of its own and holds no secrets — everything it ships is public by definition.

Sign in, create projects and invite members, and work tasks on a board or a list: filters,
drag-and-drop status changes within the allowed transitions, a task drawer for editing and
comments, loading, empty and error states for every screen, light and dark themes. How it is put
together, for someone about to add a feature, is in [`docs/frontend.md`](../docs/frontend.md).

## Getting started

Requires Node.js **22.12 or newer** (`nvm use` reads `.nvmrc`).

```bash
npm ci
cp .env.example .env   # VITE_API_URL — validated at dev/build start and again in the browser
npm run dev            # http://localhost:5173, type errors in the overlay
npm run build          # tsc -b, then vite build → dist/
```

| Script | Purpose |
| --- | --- |
| `npm run dev` / `npm run preview` | Vite dev server / serve the built `dist/` |
| `npm run build` | `tsc -b && vite build` — Vite does not type-check, so `tsc` runs first and fails the build |
| `npm run typecheck` | `tsc -b` over the app and the Vite config |
| `npm run lint` | ESLint 9 with type-aware `typescript-eslint`, `react-hooks`, `jsx-a11y` |
| `npm test` | Vitest + Testing Library (jsdom), MSW for the API |
| `npm run test:coverage` | The same, with coverage; fails below the thresholds (see Tests) |
| `npm run test:e2e` | Playwright against the compose stack (see Tests) |
| `npm run screenshots` | Regenerate the README screenshots in `docs/images/` from the running compose stack |

TypeScript runs under the same strict flags as the server. Imports use the `@/` alias for `src/`
(configured in both `tsconfig.app.json` and `vite.config.ts`). Tailwind v4 reads its tokens from
[`src/styles/tokens.css`](src/styles/tokens.css); dark mode follows a `dark` class on `<html>`.
Commit hooks (installed by `npm ci` in `server/`) lint and format staged `web/` files once this
app's dependencies are installed.

## Tests

**Component and unit tests** (`npm test`) run in jsdom. New tests mock the API with
[MSW](https://mswjs.io), which intercepts at the network layer, so the real API client runs
(headers, the silent refresh, error parsing). Call `setupMswServer()` at the top of the file, then
`server.use(...)` per test. Fixtures in `src/test/msw/fixtures.ts` are typed against
`src/lib/api-types.ts`, so a contract change is one edit and the compiler finds every fixture it
breaks. `src/test/api-mock.ts` (a `fetch` spy) still backs the older screen tests.

The tests worth knowing about:

- `features/auth/refresh-dedupe.test.tsx`: three concurrent `401 token_expired` produce exactly one
  `POST /auth/refresh`. Without that guard, the second refresh replays a rotated token and the
  server ends every session the user has.
- `features/projects/member-table-gating.test.tsx`: the project page rendered as each of the four
  roles. The expectations are written out, not computed with `can()`.
- `features/auth/auth-errors.test.tsx`: each error status from #54 on the login and register forms.

**Coverage** (`npm run test:coverage`) is set higher where the client keeps logic that breaks
invisibly:

| Scope | Lines | Branches |
| --- | --- | --- |
| `src/lib/**` | 85 | 70 |
| `src/features/auth/**` | 85 | 65 |
| everything | 70 | 60 |

When the gate blocks a legitimate change, lower the number in the same PR and say why.

**End to end** (`npm run test:e2e`, Playwright, Chromium) runs against the real stack:

```bash
RATE_LIMIT_MAX=10000 docker compose up -d   # repository root; one browser exceeds 100 req/min
npx playwright install chromium             # once
npm run test:e2e                            # web/
```

- `e2e/journey.spec.ts`: register → log in → create a project → invite a member → create a task →
  move it → comment → sign out.
- `e2e/viewer.spec.ts`: a viewer sees no write actions, and the server answers 403 when they are
  forced.
- Both scan the login screen, the board and the task drawer with axe, failing on serious or
  critical violations.

Each test registers its own users, so runs can repeat and run in parallel. A failure keeps a trace,
a screenshot and a video in `test-results/` (`npx playwright show-trace <path>`). On Windows or
macOS, start the stack with `CHOKIDAR_USEPOLLING=true` too, or the containers will not see edits.

## Layout

```
web/
  src/
    app/               # router, providers, error boundary
    features/
      auth/            # login, register, session, silent refresh
      projects/        # list, detail, members
      tasks/           # board, filters, detail drawer, comments
    components/
      ui/              # design-system primitives
      layout/          # app shell, nav
    lib/
      api-client.ts    # typed fetch wrapper, error mapping, refresh-on-401
      query.ts         # TanStack Query setup
    styles/
  index.html
  vite.config.ts
  package.json
```

## Stack

| Concern | Choice |
| --- | --- |
| Framework | React 19 + TypeScript, Vite |
| Routing | React Router |
| Server state | TanStack Query — caching, retries and invalidation belong there, not in `useEffect` |
| Forms | React Hook Form + zod, sharing the API's validation rules |
| Styling | Tailwind CSS with design tokens |
| Testing | Vitest + Testing Library, Playwright for E2E |

## Deployment

A **Render Static Site** (free tier, no container, no cold start), built with `npm run build` and
published from `web/dist`. `VITE_API_URL` points at the API service, and the API's `CORS_ORIGINS`
must list the static site's origin — those two settings are a pair, and changing one without the
other is the most common way this deployment breaks.

Vite inlines `VITE_*` variables into the bundle at **build** time. They are public: anything secret
must stay on the server.

## Conventions

- **The API client is the only place that calls `fetch`.** A component that fetches directly cannot
  be given retries, auth refresh or consistent error handling.
- **Errors are rendered from the API's error shape** (`code`, `message`, `requestId`). Surface the
  request id in the UI — it is what makes a screenshot searchable in the logs.
- **Access tokens live in memory, not `localStorage`.** The refresh token is handled per the
  decision recorded in [#53](https://github.com/jessiicamaru/task-management/issues/53).
- Every interactive element is reachable by keyboard and labelled. Accessibility is part of the
  acceptance criteria, not a follow-up.

## Loading, empty and error states

Every list and detail screen has all three, from shared components in `src/components/ui/`:

| Screen | Loading | Empty | Error |
| --- | --- | --- | --- |
| Projects list | card skeletons | `none-yet` (create a project) | `ApiErrorView` |
| Project detail | header skeleton | none (a project always exists) | `ApiErrorView` + back link |
| Task board / list | column and row skeletons | `none-yet` vs `no-matches` | `ApiErrorView` per column |
| Task drawer | field skeletons | none | `ApiErrorView` |
| Comments | comment skeletons | composer only | `ApiErrorView` (compact) |

- **Loading**: `DelayedLoading` shows nothing for 200 ms (a fast response never flashes), then the
  skeleton, then after 10 s a "server is waking up" message. On the free tier a cold start takes up
  to a minute, and that message keeps it from reading as broken.
- **Empty**: `EmptyState kind=...` with `none-yet` (offer to create), `no-matches` (offer to clear
  the filters) or `not-visible` (explain why nothing is shown).
- **Error**: `ApiErrorView` is the one renderer for a failed request:

  | Status | Treatment |
  | --- | --- |
  | 401 | session ended, back to sign-in **once** however many requests failed (`lib/session-expiry.ts`) |
  | 403 | no permission, naming the role needed when known |
  | 404 | not found; never mentions permissions (non-members get 404 too) |
  | 409 | changed meanwhile; the task drawer shows the current value and a Reapply |
  | 422 | field-level through `toFormErrors`; otherwise the field list |
  | 429 | "try again in N seconds" from `Retry-After` |
  | 5xx, timeout, network | retry button |

  Every error surface shows the `requestId` with a copy button. Error toasts stay until dismissed.
- **Render errors**: a root `ErrorBoundary` and a per-route `errorElement` show a reload and the
  request id, never a white page.
- **Offline**: a banner while the browser is offline. TanStack Query pauses mutations and sends
  them on reconnect; the banner says how many are waiting.

## Mutation pattern

Every optimistic mutation follows the same steps. The second is the one skipped under time
pressure, and skipping it leaves the UI showing a change the server rejected:

1. `onMutate`: `cancelQueries` for the affected keys, **snapshot** them, apply the change.
2. `onError`: **restore the snapshot and tell the user** (toast with the reason and request id).
3. `onSuccess`: write the server's version into the cache.
4. `onSettled`: invalidate, so the cache converges on the server.

See `useChangeTaskStatus` and `useUpdateTask` in `src/features/tasks/tasks-api.ts`. Mutations that
are not optimistic (most project and member changes) skip steps 1 and 2 and report failures from
the caller.

## Fault injector (development only)

`npm run dev` shows a **Fault** selector in the bottom-left corner. It makes every API call outside
`/auth` fail a chosen way (401, 403, 404, 409, 429, 500, network down, or a 12-second response that
crosses the cold-start threshold) so each treatment above can be checked by hand. It is compiled
out of production builds (`import.meta.env.DEV`). `/dev/ui` shows every treatment side by side.
