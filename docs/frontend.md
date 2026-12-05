# Frontend architecture

How `web/` is put together, for someone about to add a feature. Day-to-day conventions, scripts and
the screen-state rules are in [`web/README.md`](../web/README.md); this page is the shape behind
them.

## Layout: by feature, not by kind

```
web/src/
  app/          router, providers, route guards, error boundary
  features/
    auth/       login and register screens, the session, the refresh
    projects/   list, detail, members, permissions.ts
    tasks/      board and list, filters, the task drawer, comments
  components/
    ui/         the design system: buttons, inputs, dialogs, toasts, state views
    layout/     the app shell
  lib/          the API client, the query client, config, theme, session expiry
  styles/       tokens.css: every colour, radius and shadow as a CSS variable
```

A feature folder holds its screens, its components and its `*-api.ts`: the hooks that read and
write its data. A new capability is a new folder, and it imports from `components/ui` and `lib`,
never from another feature's internals.

## A request, end to end

```mermaid
flowchart LR
    screen[Screen component] --> hook[useTasks / useUpdateTask<br/>features/*-api.ts]
    hook --> rq[TanStack Query<br/>cache, retries, cancellation]
    rq --> client[lib/api-client.ts<br/>the only fetch]
    client -->|Bearer access token| api[(API)]
    client -.->|401 token_expired| refresh[single-flight refresh<br/>features/auth/session.tsx]
    refresh -.->|new token, retry once| client
```

- **Components never call `fetch`.** They call a hook from their feature's `*-api.ts`. The hook owns
  the query key, and the API client owns everything about HTTP: the base URL from `VITE_API_URL`,
  the bearer token, JSON, the error envelope turned into an `ApiError` (status, `code`, `message`,
  `details`, `requestId`, `retryAfter`), and the silent refresh.
- **Retries:** queries never retry a 4xx and retry a 5xx once; mutations never retry
  (`lib/query.ts`). A changed filter aborts the superseded request, so a slow old response cannot
  overwrite a newer one.

## The session

- The **access token lives in memory** only. It is gone on reload, and the app gets a new one at
  start-up from the refresh token. That is an `HttpOnly` cookie the browser sends to
  `/api/v1/auth/refresh`; script never sees it ([ADR 0008](adr/0008-refresh-token-httponly-cookie.md)).
  `localStorage` holds only `tm_session`, a hint that there may be a session to restore, so a
  visitor who never signed in sends no refresh. The auth calls use `credentials: 'include'`: locally
  the API is another origin (`:3000`), and without it the browser would neither store nor send the
  cookie.
- **One refresh at a time.** When several requests hit `401 token_expired` together, the first
  starts a refresh and the others wait for it. Each would otherwise send the same refresh cookie,
  and the server treats the second use as theft and ends every session of the user
  ([ADR 0002](adr/0002-opaque-refresh-tokens.md)). `features/auth/refresh-dedupe.test.tsx` is the
  regression test; it fails when the guard is removed.
- **A session that cannot be refreshed ends once.** Every 401 the refresh cannot recover reports to
  `lib/session-expiry.ts`, which turns many of them into a single redirect to the login screen, with
  "Your session ended" on it.
- **Sign-out in one tab signs out the others**, through a `BroadcastChannel`.

## Routes

`app/router.tsx` is the whole map. `PublicOnlyRoute` wraps login and register, `ProtectedRoute`
wraps everything else, and each level has an error boundary, so a crashing screen shows a reload
button rather than a blank page. The **task drawer is a nested route**
(`/projects/:projectId/tasks/:taskId`): a task is linkable, and the back button closes it.

## Server state: query keys

Keys are built by one factory per feature, so invalidating a parent refreshes everything under it:

```
['projects']                                   projectKeys.all
  ['projects', 'list', {limit, cursor}]          a page of my projects
  ['projects', 'detail', id]                     one project
    ['projects', 'detail', id, 'members']          its members
['tasks']                                      taskKeys.all
  ['tasks', 'project', projectId, 'list', query] a board column or list, by query string
  ['tasks', 'detail', taskId]                    one task
    ['tasks', 'detail', taskId, 'comments']        its comments
```

A mutation invalidates the narrowest keys that cover what it changed: a comment refreshes its task
and the project's lists, where the card shows the comment count; a status change refreshes the
project's lists, the task, and the project detail, whose counts by status moved. Optimistic updates follow one pattern: snapshot, apply, roll back on error, then
invalidate. It is spelled out in [`web/README.md`](../web/README.md#mutation-pattern).

## Permissions

`features/projects/permissions.ts` exports `can(role, action, context)`, and screens use it to
**hide** what the user may not do. It is a usability affordance, not a security boundary: the server
checks every request on its own, and a hidden action forced through the API gets a 403 (the
Playwright viewer story checks exactly that). Keep the two in step:
`features/projects/member-table-gating.test.tsx` renders the project page as each role, with the
expectations written out from the server's authorization matrix.

## Design tokens and themes

`styles/tokens.css` defines every colour, radius and shadow as a CSS variable, once for light and
once for dark. Tailwind v4 reads them, so components use semantic classes (`bg-surface`,
`text-fg-muted`, `border-border`) and never a raw colour. Dark mode is a `dark` class on `<html>`,
set by `lib/theme.tsx` from the saved choice or the system preference. axe runs on the main screens
in the end-to-end suite and fails on serious contrast problems, so a new token pair has to pass it
in both themes.

## Adding a feature

1. A folder under `features/`, with a `*-api.ts` whose hooks use a key factory like the ones above.
2. Types for the API's shapes in `lib/api-types.ts`. They are checked against
   `server/openapi.json`, so a mismatch fails a test.
3. Screens built from `components/ui`, with the loading, empty and error states from
   [`web/README.md`](../web/README.md#loading-empty-and-error-states).
4. A route in `app/router.tsx`, inside `ProtectedRoute` unless it is public.
5. Role gating with `can()` when the server restricts the action, and a test that renders it as each
   role.
6. Component tests with MSW (`src/test/msw/`), and a step in the Playwright journey if it is part of
   the main path.

## Troubleshooting

Each entry was reproduced, with the symptom as you meet it.

**Every request fails with a CORS error in the browser console, and the app shows nothing.** The
app's origin is not in the API's `CORS_ORIGINS`. The API answers the preflight with no
`Access-Control-Allow-Origin` header (here it even falls through to a `401`), so the browser blocks
the response:

```text
$ curl -si -X OPTIONS localhost:3000/api/v1/projects -H "Origin: http://localhost:4173" \
    -H "Access-Control-Request-Method: GET" | grep -i "^HTTP\|access-control-allow-origin"
HTTP/1.1 401 Unauthorized
```

With `Origin: http://localhost:5173`, the default allowed origin, the same request answers
`204` with `Access-Control-Allow-Origin: http://localhost:5173`. Add the app's exact origin
(scheme, host and port, no trailing slash) to `CORS_ORIGINS`. The app's URL and the API's
`CORS_ORIGINS` are a pair: change one, change the other in the same PR.

**`VITE_API_URL` was changed, and the app still calls the old API.** Vite inlines `VITE_*` values
into the bundle at **build** time. A bundle built with `https://api-one.example` keeps that URL
whatever the environment says when it is served. Rebuild after changing it; on a static host that
means a new deploy, not an environment change alone.

**`npm run build` or `npm run dev` stops with `VITE_API_URL: required`.** The variable is checked
before Vite starts. Copy `web/.env.example` to `web/.env`, or set the variable in the build
environment.

**Edits do not reload in the compose stack on Windows or macOS.** File-change events from a bind
mount often do not reach the container, so Vite never sees the edit. Add
`CHOKIDAR_USEPOLLING=true` to the root `.env` and recreate the containers
(`docker compose up -d web api`); polling costs some CPU, which is why it is off by default.

**Not reproduced yet, because nothing is deployed** (#66): a deep link that 404s after a refresh
on the static site (it needs a rewrite of every path to `index.html`), and a stale bundle after a
deploy (a cached `index.html`). They get entries here once seen on the deployed site.
