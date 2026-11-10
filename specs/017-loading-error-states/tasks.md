---

description: "Task list for loading, empty and error states (issue #62)"
---

# Tasks: Loading, empty and error states

- [X] T001 `web/src/lib/{session-expiry,fault-injector}.ts`; `api-client.ts` (retryAfter, network ApiError, fault injection); `query.ts` (401 → session expiry)
- [X] T002 `web/src/features/auth/session.tsx` subscribes (clear once, `sessionExpired`); login shows the notice
- [X] T003 `web/src/components/ui`: `RequestId`, `ApiErrorView`, `DelayedLoading`, `OfflineBanner`, `EmptyState kind`, persistent error toasts
- [X] T004 `web/src/app`: `ErrorBoundary` + `RouteErrorBoundary` on route groups; `OfflineBanner` and dev `FaultInjectorPanel` mounted
- [X] T005 Screens: projects list/detail, board, list, drawer, comments use the shared states
- [X] T006 Tests: per-status treatments, thresholds, toasts, offline, 401 once, Retry-After, network, fault injector, error state per screen, route boundary
- [X] T007 README: screen table, status table, mutation pattern, fault injector; `/dev/ui` gallery
